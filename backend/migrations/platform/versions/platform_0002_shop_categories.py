"""Add small-business categories while preserving configured names and status."""

from alembic import op
import sqlalchemy as sa

revision = "platform_0002"
down_revision = "platform_0001"
branch_labels = None
depends_on = None

CATEGORIES = (
    ("restaurant", "Restaurant / Café", "रेस्टोरेंट / कैफ़े"),
    ("meat", "Meat / Seafood Shop", "मांस / समुद्री खाद्य की दुकान"),
    ("grocery", "Grocery / Kirana", "किराना / राशन की दुकान"),
    ("garage", "Garage / Auto Repair", "गैरेज / वाहन मरम्मत"),
    ("bakery", "Bakery / Sweets", "बेकरी / मिठाई की दुकान"),
    ("produce", "Fruit / Vegetable Shop", "फल / सब्ज़ी की दुकान"),
    ("dairy", "Dairy Shop", "दूध और डेयरी की दुकान"),
    ("fashion", "Clothing / Footwear", "कपड़े / जूते की दुकान"),
    ("electronics", "Electronics / Mobile Shop", "इलेक्ट्रॉनिक्स / मोबाइल की दुकान"),
    ("hardware", "Hardware / Electrical", "हार्डवेयर / बिजली का सामान"),
    ("salon", "Salon / Beauty", "सैलून / ब्यूटी"),
    ("stationery", "Books / Stationery", "किताबें / स्टेशनरी"),
    ("general", "General Store", "जनरल स्टोर"),
    ("services", "Local Services", "स्थानीय सेवाएँ"),
    ("pet", "Pet Supplies", "पालतू जानवरों का सामान"),
    ("furniture", "Furniture / Home Goods", "फ़र्नीचर / घरेलू सामान"),
    ("jewellery", "Jewellery / Accessories", "आभूषण / एक्सेसरीज़"),
    ("other", "Other Small Business", "अन्य छोटा व्यवसाय"),
)


def upgrade():
    category = sa.table("business_categories", sa.column("code"), sa.column("name"), sa.column("name_hi"),
                        sa.column("active", sa.Boolean))
    existing = set(op.get_bind().scalars(sa.select(category.c.code)))
    op.bulk_insert(category, [dict(code=code, name=name, name_hi=name_hi, active=True)
                              for code, name, name_hi in CATEGORIES if code not in existing])


def downgrade():
    # Category rows may now be referenced by businesses or customized by admins.
    pass
