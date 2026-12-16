# Cure & Care Student Portal

A FastAPI and PostgreSQL student portal with student profiles, course enrollment, certificates, notices, and an administrator dashboard. Course checkout is deliberately a demo flow and does not collect money.

## Run locally

1. Use Python 3.11 or newer.
2. Create and activate a virtual environment, then install dependencies:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt
   ```

   For `ImportError: no pq wrapper available`, install the bundled PostgreSQL driver into this same environment:

   ```powershell
   python -m pip install --upgrade "psycopg[binary]"
   ```

   Run the app with that same activated environment so it can find `psycopg_binary`.

3. Copy `.env.example` to `.env`. Set `DATABASE_URL` to your PostgreSQL connection string and set `JWT_SECRET` to a new random value (at least 32 characters). Do not commit `.env`.
4. To provision an administrator during startup, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`; the password must be at least 10 characters. Sign in with that email and password, then use the Admin dashboard to manage courses, inspect student profiles and documents, and complete enrollments with certificates. If these variables are unset, no administrator is provisioned; a student account cannot elevate its own role.
5. To enable general document and certificate uploads, configure `CLOUDINARY_URL` in `.env`. These uploads accept PDF, JPEG, and PNG files up to 10 MB. Student profile photos and identity-card images accept JPEG or PNG up to 5 MB and are stored in PostgreSQL.
6. Start the server:

   ```powershell
   python -m uvicorn app.main:app --reload
   ```

   Visit `http://127.0.0.1:8000`; interactive API documentation is at `/docs`.

The application creates its starter tables and seeds the six course offerings listed on the [CACPRC course page](https://cacprc.com/courses) on first startup. Startup also adds missing profile-image columns to existing `student_profiles` tables without removing legacy columns. Fees are not published on that page, so the portal labels them “Fee on enquiry” and keeps payment as a no-charge demo flow. Use proper schema migrations and a production-grade deployment setup before launch.

## Main API routes

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/change-password`
- `GET /api/courses`, `POST /api/enrollments`, `POST /api/enrollments/{id}/demo-payment`
- `GET /api/student/dashboard`, `PUT /api/student/profile`, `POST /api/student/profile/photo`, `POST /api/student/profile/identity-card`, `GET /api/student/profile-image/{image_type}`, `POST /api/student/uploads`, `GET /api/notices`
- `GET /api/admin/dashboard`, `POST /api/admin/notices`, `POST /api/admin/certificates`
- `POST /api/admin/courses`, `PUT /api/admin/courses/{course_id}`, `DELETE /api/admin/courses/{course_id}`
- `POST /api/admin/enrollments/{enrollment_id}/complete` (uploads a certificate and marks the enrollment completed)

Courses with enrollment or certificate history cannot be deleted, preserving student records.

The login endpoint accepts OAuth2 form fields (`username` as the email address and `password`) and returns a bearer token. The frontend keeps the token in the current browser tab's session storage.

## Troubleshooting PostgreSQL connection refused

If startup reports `connection to server at "127.0.0.1", port 5432 failed`, the current `DATABASE_URL` points to a local PostgreSQL server that is not running. Either start the local PostgreSQL service, or use the database connection details from the Supabase dashboard (`Connect`) in `.env`, for example:

```text
DATABASE_URL=postgresql+psycopg://postgres:<DB_PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres?sslmode=require
```

Replace the placeholders with your own Supabase values; do not paste the URL or password into chat or commit `.env`. Restart Uvicorn after changing the setting. If connecting to a local database, confirm the PostgreSQL Windows service is running and listening on port 5432.

## Deployment/security notes

- Replace any database password or Cloudinary API secret that has been shared in chat, logs, or other untrusted places. Store rotated values only in deployment secrets or a local ignored `.env`.
- Use TLS, database backups, rate limits, monitored migrations, and a production secret manager before exposing this portal publicly.
- Aadhaar is optional and stored as a keyed one-way hash using `JWT_SECRET`; only its last four digits are displayed. Profile and identity-card images stay in PostgreSQL and image download endpoints require student or administrator authentication. Protect the database and backups accordingly.
- Cloudinary uploads use HTTPS delivery URLs, but the current demo does not issue access-controlled or expiring download links. Treat uploaded documents as publicly accessible until authenticated Cloudinary delivery or a protected download proxy is added.
- Demo payment completion activates enrollment without a real transaction. Replace this endpoint with a verified payment-provider webhook before accepting payments.
