import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

Mobile = Annotated[str, Field(pattern=r"^\+[1-9][0-9]{7,14}$")]
Password = Annotated[str, Field(min_length=12, max_length=128)]
Device = Annotated[str, Field(min_length=1, max_length=120)]
Purpose = Literal["verify_email", "verify_mobile", "mobile_login", "reset_password"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


def normalize_identifier(value: str) -> str:
    value = value.strip().casefold()
    if re.fullmatch(r"[6-9][0-9]{9}", value):
        return "+91" + value
    return value


class Signup(Input):
    full_name: str = Field(min_length=2, max_length=120)
    mobile: Mobile
    email: EmailStr
    password: Password
    confirm_password: Password
    accept_terms: Literal[True]
    accept_privacy: Literal[True]
    business_name: str | None = Field(default=None, min_length=2, max_length=160)
    category_code: str | None = Field(default=None, min_length=1, max_length=32)

    @field_validator("business_name", mode="before")
    @classmethod
    def trim_business_name(cls, value):
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def matching_passwords(self):
        if self.password != self.confirm_password:
            raise ValueError("Passwords do not match")
        if (self.business_name is None) != (self.category_code is None):
            raise ValueError("Enter both the business name and category")
        return self


class Identifier(Input):
    identifier: str = Field(min_length=3, max_length=254)

    @field_validator("identifier")
    @classmethod
    def normalize(cls, value):
        return normalize_identifier(value)


class PasswordLogin(Identifier):
    password: str = Field(min_length=1, max_length=128)
    device_name: Device = "Mobile"


class Challenge(Identifier):
    purpose: Purpose


class Code(Challenge):
    code: str = Field(pattern=r"^[0-9]{6}$")


class Verify(Code):
    purpose: Literal["verify_email", "verify_mobile", "mobile_login"]
    device_name: Device = "Mobile"


class ResetPassword(Code):
    purpose: Literal["reset_password"]
    password: Password
    confirm_password: Password

    @model_validator(mode="after")
    def matching_passwords(self):
        if self.password != self.confirm_password:
            raise ValueError("Passwords do not match")
        return self


class Refresh(Input):
    refresh_token: str = Field(min_length=40, max_length=150)


class Deactivation(Input):
    password: str = Field(min_length=1, max_length=128)


class Tokens(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"]
