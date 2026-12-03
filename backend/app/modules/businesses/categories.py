from dataclasses import dataclass

GOODS_CATEGORIES = {"meat", "grocery", "garage"}


def retail_settings_key(category):
    return category if category in GOODS_CATEGORIES else "medical"


@dataclass(frozen=True)
class WorkspaceProfile:
    key: str
    medicine_catalogue: bool = False
    drug_licence_required: bool = False
    expiry_required: bool = False

    def view(self):
        return {
            "key": self.key,
            "medicine_catalogue": self.medicine_catalogue,
            "drug_licence_required": self.drug_licence_required,
            "expiry_required": self.expiry_required,
        }


DEFAULT_PROFILE = WorkspaceProfile("other")
PROFILES = {
    code: WorkspaceProfile(code, True, True, True)
    for code in ("pharmacy", "distributor", "wholesale")
}
PROFILES.update({code: WorkspaceProfile(code, True, False, True) for code in ("healthcare", "equipment")})
PROFILES.update({code: WorkspaceProfile(code) for code in (
    "restaurant", "meat", "grocery", "garage", "bakery", "produce", "dairy", "fashion", "electronics",
    "hardware", "salon", "stationery", "general", "services", "pet", "furniture", "jewellery", "other",
)})


def workspace_profile(category_code):
    # Uncategorized legacy records keep their original medicine permissions.
    if category_code is None:
        return PROFILES["pharmacy"]
    return PROFILES.get(category_code, DEFAULT_PROFILE)
