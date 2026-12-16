"""Company design packs: prebuilt card designs made for one named company.

Everyone can browse the packs and their previews; only people of that company's workspace can put a design on a card. A pack is a
private concept design of a real brand, so it is off until our staff switch it on after a written approval, and switching it off
is always possible (the cards then fall back to their normal design). The design files are static pages in the web app under
`public/company-packs/<slug>/` (see `packs.services`)."""
import uuid

from django.conf import settings
from django.db import models


class CompanyPack(models.Model):
    slug = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=80)
    name_ar = models.CharField(max_length=80, blank=True)
    sector = models.CharField(max_length=40, blank=True)
    # {primary, secondary, accent, ink}: hex strings.
    colors = models.JSONField(default=dict, blank=True)
    # The lower-case e-mail domains of the company. A workspace whose VERIFIED company domain is one of them may use the pack.
    domains = models.JSONField(default=list, blank=True)
    logo_file = models.CharField(max_length=80, default="logo.svg")
    enabled = models.BooleanField(default=False)
    approval_note = models.TextField(blank=True)
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    approved_at = models.DateTimeField(null=True, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "name"]

    def __str__(self):
        return self.slug


class PackDesign(models.Model):
    pack = models.ForeignKey(CompanyPack, on_delete=models.CASCADE, related_name="designs")
    key = models.SlugField(max_length=40)
    name = models.CharField(max_length=80)
    name_ar = models.CharField(max_length=80, blank=True)
    description = models.CharField(max_length=300, blank=True)
    description_ar = models.CharField(max_length=300, blank=True)
    mechanic = models.CharField(max_length=60, blank=True)
    # True once the design file has been delivered to the web app.
    ready = models.BooleanField(default=False)
    enabled = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "key"]
        constraints = [models.UniqueConstraint(fields=["pack", "key"], name="packdesign_key_unique_per_pack")]

    def __str__(self):
        return f"{self.pack_id}/{self.key}"


class PackGrant(models.Model):
    """Staff let one company workspace use a pack (for a company whose domain is not in the pack, or not verified yet)."""

    SOURCES = [("staff", "staff"), ("domain", "domain")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    pack = models.ForeignKey(CompanyPack, on_delete=models.CASCADE, related_name="grants")
    workspace = models.ForeignKey("workspaces.Workspace", on_delete=models.CASCADE, related_name="pack_grants")
    granted_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    granted_at = models.DateTimeField(auto_now_add=True)
    source = models.CharField(max_length=10, choices=SOURCES, default="staff")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["pack", "workspace"], name="packgrant_unique")]
