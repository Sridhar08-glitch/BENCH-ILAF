"""Create the company packs of packs/catalogue.json. Safe to run again: it never touches what staff edited (enabled, domains,
approval, grants, the ready and enabled switches of a design). `--reset-meta` also refreshes names, colours, logo file and the
designs' texts from the catalogue."""
import json
from pathlib import Path

from django.core.management.base import BaseCommand

from packs.models import CompanyPack, PackDesign

CATALOGUE = Path(__file__).resolve().parents[2] / "catalogue.json"
PACK_META = ("name", "name_ar", "sector", "colors", "logo_file")
DESIGN_META = ("name", "name_ar", "description", "description_ar", "mechanic")


def load():
    return json.loads(CATALOGUE.read_text(encoding="utf-8"))["packs"]


def seed(reset_meta=False):
    """Returns (packs created, designs created, rows refreshed)."""
    made_packs = made_designs = refreshed = 0
    for order, row in enumerate(load()):
        pack, created = CompanyPack.objects.get_or_create(
            slug=row["slug"],
            defaults={**{k: row[k] for k in PACK_META}, "sort_order": order, "enabled": False, "domains": []},
        )
        made_packs += created
        if not created and reset_meta:
            for key in PACK_META:
                setattr(pack, key, row[key])
            pack.sort_order = order
            pack.save()
            refreshed += 1
        for position, d in enumerate(row["designs"]):
            design, was_new = PackDesign.objects.get_or_create(
                pack=pack, key=d["key"], defaults={**{k: d[k] for k in DESIGN_META}, "sort_order": position, "ready": bool(d.get("ready", False)), "enabled": True},
            )
            made_designs += was_new
            if not was_new and reset_meta:
                for key in DESIGN_META:
                    setattr(design, key, d[key])
                design.sort_order = position
                design.save()
                refreshed += 1
    return made_packs, made_designs, refreshed


class Command(BaseCommand):
    help = "Create the company design packs from packs/catalogue.json (idempotent; never changes what staff edited)."

    def add_arguments(self, parser):
        parser.add_argument("--reset-meta", action="store_true", help="Also refresh names, colours and design texts from the catalogue.")

    def handle(self, *args, **options):
        packs, designs, refreshed = seed(options["reset_meta"])
        if options["verbosity"] > 0:
            self.stdout.write(f"Company packs: {packs} created, {designs} designs created, {refreshed} refreshed.")
