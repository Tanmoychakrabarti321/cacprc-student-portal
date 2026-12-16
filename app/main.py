import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.security import OAuth2PasswordRequestForm, OAuth2PasswordBearer
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, inspect, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, defer, joinedload, undefer

from app.database import Base, SessionLocal, engine, get_db
from app.models import Certificate, Course, Enrollment, Notice, StudentProfile, StudentUpload, User
from app.schemas import CourseRequest, NoticeRequest, PasswordChangeRequest, RegisterRequest, StudentProfileRequest, UserResponse
from app.security import create_access_token, decode_access_token, hash_aadhaar_number, hash_password, verify_password
from app.storage import read_profile_image, store_upload

load_dotenv()
app = FastAPI(title="Cure & Care Student Portal", version="1.0.0")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")
STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


def migrate_profile_image_columns():
    existing_columns = {
        column["name"] for column in inspect(engine).get_columns("student_profiles")
    }
    binary_type = "BYTEA" if engine.dialect.name == "postgresql" else "BLOB"
    new_columns = {
        "photo_data": binary_type,
        "photo_content_type": "VARCHAR(32)",
        "identity_card_data": binary_type,
        "identity_card_content_type": "VARCHAR(32)",
    }
    with engine.begin() as connection:
        for column, column_type in new_columns.items():
            if column not in existing_columns:
                connection.execute(
                    text(f'ALTER TABLE student_profiles ADD COLUMN "{column}" {column_type}')
                )


@app.on_event("startup")
def initialize_database():
    Base.metadata.create_all(bind=engine)
    migrate_profile_image_columns()
    with SessionLocal() as db:
        if db.scalar(select(Course.id).limit(1)) is None:
            db.add_all(
                [
                    Course(
                        title="Certificate Course — 6 Months",
                        category="CERTIFICATE COURSE",
                        description="Targeted short course for specializations such as cupping. Classes: Sunday.",
                        duration="06 Months",
                        price=0,
                    ),
                    Course(
                        title="Skill DPT — Weekday Batch",
                        category="DIPLOMA IN PHYSIOTHERAPY",
                        description="Skill-focused Diploma in Physiotherapy. Classes: Friday & Saturday, plus Tuesday & Wednesday.",
                        duration="24 Months",
                        price=0,
                    ),
                    Course(
                        title="Skill DPT — Weekend Batch",
                        category="DIPLOMA IN PHYSIOTHERAPY",
                        description="Skill-focused Diploma in Physiotherapy. Classes: Sunday & Thursday.",
                        duration="24 Months",
                        price=0,
                    ),
                    Course(
                        title="Advance D.P.T (Professional)",
                        category="PROFESSIONAL PROGRAM",
                        description="For professionals interested in areas such as sports physiotherapy and advanced fitness management. Classes: Thursday & Sunday.",
                        duration="12 Months",
                        price=0,
                    ),
                    Course(
                        title="BPT (Professional)",
                        category="BACHELOR OF PHYSIOTHERAPY",
                        description="Bachelor of Physiotherapy program. Schedule: Regular.",
                        duration="36 Months",
                        price=0,
                    ),
                    Course(
                        title="Certificate Course — 3 Months",
                        category="CERTIFICATE COURSE",
                        description="Targeted short course for specializations such as cupping. Classes: Sunday.",
                        duration="03 Months",
                        price=0,
                    ),
                ]
            )
        admin_email = os.getenv("ADMIN_EMAIL", "").strip().lower()
        admin_password = os.getenv("ADMIN_PASSWORD", "")
        if bool(admin_email) != bool(admin_password):
            raise RuntimeError("Set both ADMIN_EMAIL and ADMIN_PASSWORD to provision the administrator.")
        if admin_email and admin_password:
            if len(admin_password) < 10:
                raise RuntimeError("ADMIN_PASSWORD must be at least 10 characters.")
            existing_admin = db.scalar(select(User).where(User.email == admin_email))
            if existing_admin is None:
                db.add(
                    User(
                        full_name="Portal Administrator",
                        email=admin_email,
                        password_hash=hash_password(admin_password),
                        role="admin",
                    )
                )
        db.commit()


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(STATIC_DIR / "index.html")


def current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> User:
    user_id = decode_access_token(token)
    user = db.get(User, user_id) if user_id else None
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Please sign in again.")
    return user


def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrator access required.")
    return user


def profile_response(profile: StudentProfile | None) -> dict:
    if profile is None:
        return {
            "address": "",
            "blood_group": "",
            "alternate_phone": "",
            "educational_qualification": "",
            "aadhaar_masked": "",
            "photo_available": False,
            "identity_card_available": False,
        }
    return {
        "address": profile.address,
        "blood_group": profile.blood_group,
        "alternate_phone": profile.alternate_phone,
        "educational_qualification": profile.educational_qualification,
        "aadhaar_masked": f"XXXX XXXX {profile.aadhaar_last4}" if profile.aadhaar_last4 else "",
        "photo_available": profile.photo_content_type is not None,
        "identity_card_available": profile.identity_card_content_type is not None,
    }


def load_student_profile(db: Session, student_id: int) -> StudentProfile | None:
    return db.scalar(
        select(StudentProfile)
        .options(defer(StudentProfile.photo_data), defer(StudentProfile.identity_card_data))
        .where(StudentProfile.student_id == student_id)
    )


@app.post("/api/auth/register", response_model=UserResponse, status_code=201)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    user = User(
        full_name=payload.full_name.strip(),
        email=str(payload.email).lower(),
        phone=payload.phone.strip(),
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    return user


@app.post("/api/auth/login")
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == form.username.lower()))
    if user is None or not verify_password(form.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": UserResponse.model_validate(user)}


@app.get("/api/auth/me", response_model=UserResponse)
def me(user: User = Depends(current_user)):
    return user


@app.post("/api/auth/change-password")
def change_password(
    payload: PasswordChangeRequest,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"message": "Password changed successfully."}


@app.get("/api/courses")
def list_courses(db: Session = Depends(get_db)):
    return db.scalars(select(Course).order_by(Course.id)).all()


@app.post("/api/enrollments", status_code=201)
def enroll(course_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if course is None:
        raise HTTPException(status_code=404, detail="Course not found.")
    enrollment = Enrollment(student_id=user.id, course_id=course_id)
    db.add(enrollment)
    try:
        db.commit()
        db.refresh(enrollment)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="You are already enrolled in this course.")
    return {
        "id": enrollment.id,
        "status": enrollment.status,
        "course": course.title,
        "amount": course.price if course.price > 0 else None,
        "payment_url": f"/?payment={enrollment.id}",
        "message": "Demo checkout only. No real payment has been taken.",
    }


@app.post("/api/enrollments/{enrollment_id}/demo-payment")
def complete_demo_payment(
    enrollment_id: int,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    enrollment = db.get(Enrollment, enrollment_id)
    if enrollment is None or enrollment.student_id != user.id:
        raise HTTPException(status_code=404, detail="Enrollment not found.")
    if enrollment.status == "active":
        return {"message": "Demo payment was already completed.", "status": enrollment.status}
    enrollment.status = "active"
    db.commit()
    return {"message": "Demo payment complete. This was not a real transaction.", "status": enrollment.status}


@app.put("/api/student/profile")
def update_student_profile(
    payload: StudentProfileRequest,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    profile = load_student_profile(db, user.id)
    if profile is None:
        profile = StudentProfile(student_id=user.id)
        db.add(profile)

    user.full_name = payload.full_name.strip()
    user.phone = payload.phone.strip()
    profile.address = payload.address.strip()
    profile.blood_group = payload.blood_group
    profile.alternate_phone = payload.alternate_phone.strip()
    profile.educational_qualification = payload.educational_qualification.strip()
    if payload.clear_aadhaar:
        profile.aadhaar_digest = None
        profile.aadhaar_last4 = None
    elif payload.aadhaar_number:
        profile.aadhaar_digest = hash_aadhaar_number(payload.aadhaar_number)
        profile.aadhaar_last4 = payload.aadhaar_number[-4:]

    db.commit()
    return {"user": UserResponse.model_validate(user), "profile": profile_response(profile)}


async def save_profile_image(
    file: UploadFile,
    user: User,
    db: Session,
    *,
    field: str,
    content_type_field: str,
) -> dict[str, str]:
    content, content_type = await read_profile_image(file)
    profile = load_student_profile(db, user.id)
    if profile is None:
        profile = StudentProfile(student_id=user.id)
        db.add(profile)
    setattr(profile, field, content)
    setattr(profile, content_type_field, content_type)
    db.commit()
    return {"message": "Image uploaded successfully."}


def profile_image_response(profile: StudentProfile | None, image_type: str) -> Response:
    image_fields = {
        "photo": ("photo_data", "photo_content_type"),
        "identity-card": ("identity_card_data", "identity_card_content_type"),
    }
    if image_type not in image_fields:
        raise HTTPException(status_code=404, detail="Profile image not found.")
    data_field, content_type_field = image_fields[image_type]
    image_data = getattr(profile, data_field, None) if profile else None
    content_type = getattr(profile, content_type_field, None) if profile else None
    if image_data is None or content_type not in {"image/jpeg", "image/png"}:
        raise HTTPException(status_code=404, detail="Profile image not found.")
    return Response(
        content=image_data,
        media_type=content_type,
        headers={"Cache-Control": "private, no-store"},
    )


def load_profile_image(db: Session, student_id: int, image_type: str) -> Response:
    image_fields = {
        "photo": ("photo_data", "identity_card_data"),
        "identity-card": ("identity_card_data", "photo_data"),
    }
    if image_type not in image_fields:
        raise HTTPException(status_code=404, detail="Profile image not found.")
    data_field, other_data_field = image_fields[image_type]
    profile = db.scalar(
        select(StudentProfile)
        .options(
            undefer(getattr(StudentProfile, data_field)),
            defer(getattr(StudentProfile, other_data_field)),
        )
        .where(StudentProfile.student_id == student_id)
    )
    return profile_image_response(profile, image_type)


@app.post("/api/student/profile/photo", status_code=201)
async def upload_profile_photo(
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return await save_profile_image(
        file,
        user,
        db,
        field="photo_data",
        content_type_field="photo_content_type",
    )


@app.post("/api/student/profile/identity-card", status_code=201)
async def upload_identity_card(
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return await save_profile_image(
        file,
        user,
        db,
        field="identity_card_data",
        content_type_field="identity_card_content_type",
    )


@app.get("/api/student/profile-image/{image_type}")
def get_student_profile_image(
    image_type: str,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return load_profile_image(db, user.id, image_type)


@app.get("/api/admin/students/{student_id}/profile-image/{image_type}")
def get_admin_student_profile_image(
    student_id: int,
    image_type: str,
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
):
    return load_profile_image(db, student_id, image_type)


@app.get("/api/student/dashboard")
def student_dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    enrollments = db.scalars(
        select(Enrollment).options(joinedload(Enrollment.course)).where(Enrollment.student_id == user.id)
    ).all()
    certificates = db.scalars(
        select(Certificate)
        .options(joinedload(Certificate.course))
        .where(Certificate.student_id == user.id)
        .order_by(Certificate.created_at.desc())
    ).all()
    uploads = db.scalars(
        select(StudentUpload).where(StudentUpload.student_id == user.id).order_by(StudentUpload.created_at.desc())
    ).all()
    notices = db.scalars(select(Notice).order_by(Notice.created_at.desc()).limit(10)).all()
    profile = load_student_profile(db, user.id)
    return {
        "user": UserResponse.model_validate(user),
        "profile": profile_response(profile),
        "enrollments": [
            {"id": e.id, "status": e.status, "course": e.course, "enrolled_at": e.enrolled_at}
            for e in enrollments
        ],
        "certificates": [
            {
                "id": c.id,
                "course_id": c.course_id,
                "title": c.title,
                "course": c.course.title,
                "file_url": c.file_url,
                "created_at": c.created_at,
            }
            for c in certificates
        ],
        "uploads": uploads,
        "notices": notices,
    }


@app.post("/api/student/uploads", status_code=201)
async def upload_student_file(
    title: str = Form(min_length=2, max_length=180),
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    stored = await store_upload(file, "student-documents")
    upload = StudentUpload(student_id=user.id, title=title.strip(), **stored)
    db.add(upload)
    db.commit()
    db.refresh(upload)
    return upload


@app.get("/api/notices")
def list_notices(db: Session = Depends(get_db)):
    return db.scalars(select(Notice).order_by(Notice.created_at.desc()).limit(30)).all()


@app.get("/api/admin/dashboard")
def admin_dashboard(_: User = Depends(admin_user), db: Session = Depends(get_db)):
    students = db.scalars(select(User).where(User.role == "student").order_by(User.created_at.desc())).all()
    enrollments = db.scalars(
        select(Enrollment).options(joinedload(Enrollment.student), joinedload(Enrollment.course)).order_by(Enrollment.enrolled_at.desc())
    ).all()
    uploads = db.scalars(
        select(StudentUpload).options(joinedload(StudentUpload.student)).order_by(StudentUpload.created_at.desc())
    ).all()
    certificates = db.scalars(
        select(Certificate)
        .options(joinedload(Certificate.student), joinedload(Certificate.course))
        .order_by(Certificate.created_at.desc())
    ).all()
    profiles = db.scalars(
        select(StudentProfile)
        .options(
            joinedload(StudentProfile.student),
            defer(StudentProfile.photo_data),
            defer(StudentProfile.identity_card_data),
        )
        .order_by(StudentProfile.student_id)
    ).all()
    notices = db.scalars(select(Notice).order_by(Notice.created_at.desc())).all()
    return {
        "students": [UserResponse.model_validate(student) for student in students],
        "profiles": [
            {
                "student_id": profile.student_id,
                "student": profile.student.full_name,
                "email": profile.student.email,
                "phone": profile.student.phone,
                "address": profile.address,
                "blood_group": profile.blood_group,
                "alternate_phone": profile.alternate_phone,
                "educational_qualification": profile.educational_qualification,
                "aadhaar_masked": f"XXXX XXXX {profile.aadhaar_last4}" if profile.aadhaar_last4 else "",
                "photo_available": profile.photo_content_type is not None,
                "identity_card_available": profile.identity_card_content_type is not None,
            }
            for profile in profiles
        ],
        "enrollments": [
            {
                "id": e.id,
                "student": e.student.full_name,
                "email": e.student.email,
                "course": e.course.title,
                "status": e.status,
                "enrolled_at": e.enrolled_at,
            }
            for e in enrollments
        ],
        "uploads": [
            {
                "id": upload.id,
                "student": upload.student.full_name,
                "title": upload.title,
                "file_url": upload.file_url,
                "created_at": upload.created_at,
            }
            for upload in uploads
        ],
        "certificates": [
            {
                "id": certificate.id,
                "student": certificate.student.full_name,
                "course": certificate.course.title,
                "title": certificate.title,
                "file_url": certificate.file_url,
                "created_at": certificate.created_at,
            }
            for certificate in certificates
        ],
        "notices_list": notices,
        "totals": {
            "students": len(students),
            "courses": db.scalar(select(func.count(Course.id))) or 0,
            "enrollments": len(enrollments),
            "notices": db.scalar(select(func.count(Notice.id))) or 0,
        },
    }


@app.post("/api/admin/notices", status_code=201)
def create_notice(
    payload: NoticeRequest,
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
):
    notice = Notice(title=payload.title.strip(), body=payload.body.strip())
    db.add(notice)
    db.commit()
    db.refresh(notice)
    return notice


@app.post("/api/admin/courses", status_code=201)
def create_course(
    payload: CourseRequest,
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
):
    course = Course(**payload.model_dump())
    db.add(course)
    db.commit()
    db.refresh(course)
    return course


@app.put("/api/admin/courses/{course_id}")
def update_course(
    course_id: int,
    payload: CourseRequest,
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if course is None:
        raise HTTPException(status_code=404, detail="Course not found.")
    for field, value in payload.model_dump().items():
        setattr(course, field, value)
    db.commit()
    db.refresh(course)
    return course


@app.delete("/api/admin/courses/{course_id}", status_code=204)
def delete_course(
    course_id: int,
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if course is None:
        raise HTTPException(status_code=404, detail="Course not found.")
    has_enrollments = db.scalar(select(Enrollment.id).where(Enrollment.course_id == course_id).limit(1))
    has_certificates = db.scalar(select(Certificate.id).where(Certificate.course_id == course_id).limit(1))
    if has_enrollments or has_certificates:
        raise HTTPException(
            status_code=409,
            detail="This course has enrollment or certificate history and cannot be deleted.",
        )
    db.delete(course)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.post("/api/admin/certificates", status_code=201)
async def upload_certificate(
    student_id: int = Form(...),
    course_id: int = Form(...),
    title: str = Form(min_length=2, max_length=180),
    file: UploadFile = File(...),
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
):
    student = db.get(User, student_id)
    course = db.get(Course, course_id)
    if student is None or student.role != "student" or course is None:
        raise HTTPException(status_code=404, detail="Student or course not found.")
    stored = await store_upload(file, "certificates")
    certificate = Certificate(
        student_id=student_id,
        course_id=course_id,
        title=title.strip(),
        file_url=stored["file_url"],
        public_id=stored["public_id"],
    )
    enrollment = db.scalar(
        select(Enrollment).where(
            Enrollment.student_id == student_id,
            Enrollment.course_id == course_id,
        )
    )
    if enrollment is not None:
        enrollment.status = "completed"
    db.add(certificate)
    db.commit()
    db.refresh(certificate)
    return certificate


@app.post("/api/admin/enrollments/{enrollment_id}/complete", status_code=201)
async def complete_student_course(
    enrollment_id: int,
    title: str = Form(min_length=2, max_length=180),
    file: UploadFile = File(...),
    _: User = Depends(admin_user),
    db: Session = Depends(get_db),
):
    enrollment = db.get(Enrollment, enrollment_id)
    if enrollment is None:
        raise HTTPException(status_code=404, detail="Enrollment not found.")
    certificate_title = title.strip()
    if len(certificate_title) < 2:
        raise HTTPException(status_code=422, detail="Certificate title must contain at least two characters.")
    stored = await store_upload(file, "certificates")
    certificate = Certificate(
        student_id=enrollment.student_id,
        course_id=enrollment.course_id,
        title=certificate_title,
        file_url=stored["file_url"],
        public_id=stored["public_id"],
    )
    enrollment.status = "completed"
    db.add(certificate)
    db.commit()
    db.refresh(certificate)
    return {
        "message": "Course marked complete and certificate uploaded.",
        "enrollment_id": enrollment.id,
        "status": enrollment.status,
        "certificate": certificate,
    }
