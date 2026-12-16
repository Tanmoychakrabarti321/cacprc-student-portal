import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pydantic import field_validator


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: EmailStr
    phone: str = Field(default="", max_length=32)
    password: str = Field(min_length=10, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    phone: str
    role: str


class PasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=10, max_length=128)


class NoticeRequest(BaseModel):
    title: str = Field(min_length=3, max_length=180)
    body: str = Field(min_length=3, max_length=5000)


class StudentProfileRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    phone: str = Field(default="", max_length=32)
    address: str = Field(default="", max_length=2000)
    blood_group: Literal["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] = ""
    alternate_phone: str = Field(default="", max_length=32)
    educational_qualification: str = Field(default="", max_length=180)
    aadhaar_number: str = Field(default="", max_length=20)
    clear_aadhaar: bool = False

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        name = value.strip()
        if len(name) < 2:
            raise ValueError("Full name must contain at least two characters.")
        return name

    @field_validator("aadhaar_number")
    @classmethod
    def normalize_aadhaar_number(cls, value: str) -> str:
        digits = re.sub(r"[\s-]", "", value)
        if digits and (not digits.isascii() or not digits.isdigit() or len(digits) != 12):
            raise ValueError("Aadhaar number must contain 12 digits.")
        return digits


class CourseRequest(BaseModel):
    title: str = Field(min_length=2, max_length=180)
    category: str = Field(min_length=2, max_length=100)
    description: str = Field(min_length=3, max_length=5000)
    duration: str = Field(min_length=2, max_length=80)
    price: int = Field(ge=0, le=100000000)

    @field_validator("title", "category", "description", "duration")
    @classmethod
    def normalize_course_text(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("This field cannot be blank.")
        return normalized
