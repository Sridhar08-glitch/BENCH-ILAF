"""Move each product's single picture into the new product pictures list (as its cover), keeping the same stored file."""
from django.db import migrations


def move(apps, schema_editor):
    Product = apps.get_model("cards", "Product")
    ProductImage = apps.get_model("cards", "ProductImage")
    for product in Product.objects.exclude(image="").exclude(image__isnull=True):
        if not ProductImage.objects.filter(product=product).exists():
            ProductImage.objects.create(product=product, image=product.image.name, order=0)


class Migration(migrations.Migration):
    dependencies = [("cards", "0016_product_details")]
    operations = [migrations.RunPython(move, migrations.RunPython.noop)]
