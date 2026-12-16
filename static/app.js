const API = "/api";
let accessToken = sessionStorage.getItem("cacprc_token") || "";
let currentUser = null;
let authMode = "login";
let toastTimer;
let loaderShowTimer;
let loaderHideTimer;
let activeRequestCount = 0;
let studentActiveTab = "profile";
let noticeTrigger = null;
const privateImageUrls = [];
const noticeStore = new Map();

const $ = (selector, root = document) => root.querySelector(selector);
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const money = (amount) => amount ? `₹${Number(amount).toLocaleString("en-IN")}` : "Fee on enquiry";
const courseCardHtml = (course, index, buttonLabel = "Explore") => `
  <article class="course-card">
    <div class="course-art"><span>0${index + 1} — LEARNING PATH</span><em>${["↗", "✳", "＋"][index % 3]}</em></div>
    <div class="course-info"><span class="course-category">${escapeHtml(course.category)}</span>
      <h3>${escapeHtml(course.title)}</h3><p>${escapeHtml(course.description)}</p>
      <div class="course-meta"><span>◷ &nbsp;${escapeHtml(course.duration)}</span><b>${money(course.price)}</b></div>
      <div class="course-footer"><small>Enrollment includes course access</small>
        <button class="btn btn-primary" data-enroll="${course.id}">${buttonLabel} <span>↗</span></button></div>
    </div>
  </article>`;

function showLoader() {
  activeRequestCount += 1;
  clearTimeout(loaderHideTimer);
  if (activeRequestCount === 1) {
    loaderShowTimer = setTimeout(() => {
      if (activeRequestCount > 0) {
        $("#loader").hidden = false;
        document.body.setAttribute("aria-busy", "true");
      }
    }, 140);
  }
}

function hideLoader() {
  activeRequestCount = Math.max(0, activeRequestCount - 1);
  if (activeRequestCount > 0) return;
  clearTimeout(loaderShowTimer);
  loaderHideTimer = setTimeout(() => {
    if (activeRequestCount === 0) {
      $("#loader").hidden = true;
      document.body.removeAttribute("aria-busy");
    }
  }, 140);
}

async function api(path, options = {}) {
  showLoader();
  try {
    const headers = new Headers(options.headers || {});
    if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    const response = await fetch(`${API}${path}`, { ...options, headers });
    const data = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.detail || "Something went wrong. Please try again.");
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    hideLoader();
  }
}

async function loadPrivateImage(path) {
  showLoader();
  try {
    const headers = new Headers();
    if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    const response = await fetch(`${API}${path}`, { headers });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.detail || "Unable to load this image.");
    }
    const url = URL.createObjectURL(await response.blob());
    privateImageUrls.push(url);
    return url;
  } finally {
    hideLoader();
  }
}

function releasePrivateImages() {
  privateImageUrls.splice(0).forEach((url) => URL.revokeObjectURL(url));
}

function toast(message) {
  const el = $("#toast");
  el.hidden = false;
  el.textContent = message;
  el.classList.remove("hide", "show");
  void el.offsetWidth;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove("show");
    el.classList.add("hide");
    setTimeout(() => {
      if (el.classList.contains("hide")) el.hidden = true;
    }, 240);
  }, 2800);
}

async function loadCourses() {
  try {
    const courses = await api("/courses");
    $("#course-grid").innerHTML = courses.map((course, index) => courseCardHtml(course, index)).join("");
  } catch (error) {
    $("#course-grid").innerHTML = `<div class="loading-card">${escapeHtml(error.message)} Start the API and configure PostgreSQL to load programs.</div>`;
  }
}

async function loadPublicNotices() {
  try {
    const notices = await api("/notices");
    $("#public-notices").innerHTML = notices.length
      ? notices.slice(0, 3).map((notice) => {
        noticeStore.set(String(notice.id), notice);
        const preview = notice.body.slice(0, 105);
        return `<button class="public-notice" type="button" data-notice-open="${escapeHtml(notice.id)}" aria-haspopup="dialog">
          <span class="notice-card-label">OFFICIAL NOTICE</span><b>${escapeHtml(notice.title)}</b>
          <small>${escapeHtml(preview)}${notice.body.length > preview.length ? "…" : ""}</small>
          <span class="notice-card-link">Read full notice ↗</span>
        </button>`;
      }).join("")
      : "<p>New updates will appear here. Check back soon.</p>";
  } catch (error) {
    $("#public-notices").innerHTML = "<p>Notices are temporarily unavailable.</p>";
  }
}

function openNotice(notice, trigger) {
  noticeTrigger = trigger;
  $("#notice-modal-title").textContent = notice.title || "Notice";
  $("#notice-modal-body").textContent = notice.body || "";
  const date = notice.created_at ? new Date(notice.created_at) : null;
  $("#notice-modal-date").textContent = date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", day: "numeric" }).format(date)
    : "";
  $("#notice-modal").hidden = false;
  $("#notice-modal-close").focus();
}

function closeNotice() {
  $("#notice-modal").hidden = true;
  noticeTrigger?.focus();
  noticeTrigger = null;
}

function setModalMode(mode) {
  restoreAuthForm();
  authMode = mode;
  const isRegister = mode === "register";
  $("#modal-title").textContent = isRegister ? "Start your journey." : "Welcome back.";
  $("#modal-intro").textContent = isRegister ? "Create your student account in just a moment." : "Sign in to continue your journey.";
  $("#register-fields").hidden = !isRegister;
  $("#register-fields input[name=full_name]").required = isRegister;
  $("#modal-switch").innerHTML = isRegister
    ? 'Already a student? <button type="button" data-switch="login">Log in</button>'
    : 'New to Cure & Care? <button type="button" data-switch="register">Create an account</button>';
  $("#auth-submit").innerHTML = `${isRegister ? "Create account" : "Log in"} <span>↗</span>`;
  $("#modal-message").textContent = "";
  $("#modal").hidden = false;
  $("#modal-card")?.focus();
  setTimeout(() => $("[name=email]", $("#auth-form")).focus(), 0);
}

function openPayment(enrollment) {
  const backdrop = $("#modal");
  $("#modal-title").textContent = "Your next step.";
  $("#modal-intro").textContent = "A demo checkout — no real payment will be taken.";
  $("#register-fields").hidden = true;
  $("#auth-form").innerHTML = `<div class="payment-summary"><p><b>${escapeHtml(enrollment.course)}</b></p><p>Course fee <strong>${money(enrollment.amount)}</strong></p><p class="payment-disclaimer">Demo only. This does not process a real transaction.</p><button class="btn btn-primary modal-submit" id="demo-pay">Complete demo enrollment <span>↗</span></button></div>`;
  $("#modal-switch").textContent = "";
  $("#modal-message").textContent = "";
  backdrop.hidden = false;
  $("#demo-pay").addEventListener("click", async () => {
    try {
      await api(`/enrollments/${enrollment.id}/demo-payment`, { method: "POST" });
      backdrop.hidden = true;
      restoreAuthForm();
      toast("Demo enrollment complete. No payment was collected.");
      await loadDashboard("courses");
    } catch (error) {
      $("#modal-message").textContent = error.message;
    }
  });
}

function restoreAuthForm() {
  $("#auth-form").innerHTML = `<div id="register-fields" hidden><label>Full name<input name="full_name" autocomplete="name" minlength="2"></label><label>Phone number<input name="phone" autocomplete="tel"></label></div><label>Email address<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="current-password" minlength="10" required></label><button class="btn btn-primary modal-submit" id="auth-submit">Log in <span>↗</span></button>`;
}

async function submitAuth(event) {
  event.preventDefault();
  const form = new FormData(event.target);
  const message = $("#modal-message");
  message.textContent = "";
  try {
    if (authMode === "register") {
      const payload = {
        full_name: form.get("full_name"),
        email: form.get("email"),
        phone: form.get("phone"),
        password: form.get("password")
      };
      await api("/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    }
    const loginData = new FormData();
    loginData.set("username", form.get("email"));
    loginData.set("password", form.get("password"));
    const result = await api("/auth/login", { method: "POST", body: loginData });
    accessToken = result.access_token;
    sessionStorage.setItem("cacprc_token", accessToken);
    currentUser = result.user;
    $("#modal").hidden = true;
    restoreAuthForm();
    await loadDashboard();
  } catch (error) {
    message.textContent = error.message;
  }
}

async function loadDashboard(tab = studentActiveTab) {
  try {
    currentUser = await api("/auth/me");
    $("#landing-content").hidden = true;
    $("#portal-content").hidden = false;
    $("#page-footer").hidden = true;
    $("#desktop-nav").hidden = true;
    $("#top-actions").innerHTML = `<button class="btn btn-quiet" id="logout">Log out</button>`;
    $("#portal-content").innerHTML = `<div class="dashboard" id="dashboard"><div class="dash-heading"><div><div class="eyebrow">${currentUser.role === "admin" ? "ADMINISTRATION" : "STUDENT PORTAL"}</div><h2 id="dashboard-greeting">Welcome, ${escapeHtml(currentUser.full_name.split(" ")[0])}</h2><p>${currentUser.role === "admin" ? "Manage students, courses, and notices." : "Manage your details and learning in one place."}</p></div><button class="btn btn-quiet" id="change-password">Change password</button></div><div id="dashboard-body"></div></div>`;
    $("#portal-content").scrollIntoView({ behavior: "smooth", block: "start" });
    if (currentUser.role === "admin") await renderAdmin();
    else await renderStudent(tab);
  } catch (error) {
    if (error.status === 401) {
      currentUser = null;
      accessToken = "";
      sessionStorage.removeItem("cacprc_token");
      location.reload();
    } else {
      toast(error.message);
    }
  }
}

function selectStudentTab(tab) {
  studentActiveTab = tab;
  document.querySelectorAll("[data-student-tab]").forEach((button) => {
    const active = button.dataset.studentTab === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  $("#student-profile-panel").hidden = tab !== "profile";
  $("#student-courses-panel").hidden = tab !== "courses";
}

async function renderStudent(tab = studentActiveTab) {
  const [data, courses] = await Promise.all([api("/student/dashboard"), api("/courses")]);
  const profile = data.profile;
  releasePrivateImages();
  const photoUrl = profile.photo_available ? await loadPrivateImage("/student/profile-image/photo") : null;
  const identityCardUrl = profile.identity_card_available
    ? await loadPrivateImage("/student/profile-image/identity-card")
    : null;
  const certificatesByCourse = new Map();
  data.certificates.forEach((certificate) => {
    if (!certificatesByCourse.has(certificate.course_id)) certificatesByCourse.set(certificate.course_id, certificate);
  });
  const enrolledCourseIds = new Set([
    ...data.enrollments.map((entry) => entry.course.id),
    ...data.certificates.map((certificate) => certificate.course_id)
  ]);
  const enrollmentRows = data.enrollments.map((entry) => {
    const certificate = certificatesByCourse.get(entry.course.id);
    const status = entry.status === "active" ? "Enrolled" : entry.status.replace("_", " ");
    const courseInfo = `<div><span class="course-state">${certificate ? "Completed" : escapeHtml(status)}</span><h4>${escapeHtml(entry.course.title)}</h4><small>${escapeHtml(entry.course.duration)} · ${money(entry.course.price)}</small></div>`;
    return certificate
      ? `<a class="enrolled-course completed" href="${escapeHtml(certificate.file_url)}" target="_blank" rel="noopener noreferrer">${courseInfo}<span class="certificate-hint">View certificate ↗</span></a>`
      : `<article class="enrolled-course">${courseInfo}</article>`;
  });
  const certificateOnlyCourses = [...certificatesByCourse.values()]
    .filter((certificate) => !data.enrollments.some((entry) => entry.course.id === certificate.course_id))
    .map((certificate) => `<a class="enrolled-course completed" href="${escapeHtml(certificate.file_url)}" target="_blank" rel="noopener noreferrer"><div><span class="course-state">Completed</span><h4>${escapeHtml(certificate.course)}</h4><small>${escapeHtml(certificate.title)}</small></div><span class="certificate-hint">View certificate ↗</span></a>`);
  enrollmentRows.push(...certificateOnlyCourses);
  const enrollmentList = enrollmentRows.length
    ? enrollmentRows.join("")
    : "<p class='empty-state'>You haven't enrolled in a course yet.</p>";
  const availableCourses = courses.filter((course) => !enrolledCourseIds.has(course.id));
  const availableCourseCards = availableCourses.length
    ? availableCourses.map((course, index) => courseCardHtml(course, index, "Enroll")).join("")
    : "<p class='empty-state'>You're enrolled in all available courses.</p>";
  const photoPreview = photoUrl
    ? `<img class="profile-preview" src="${escapeHtml(photoUrl)}" alt="Your profile photo">`
    : '<div class="profile-placeholder">No photo</div>';
  const identityLink = identityCardUrl
    ? `<a class="profile-file-link" href="${escapeHtml(identityCardUrl)}" target="_blank" rel="noopener noreferrer">View uploaded identity card ↗</a>`
    : '<span class="profile-note">No identity card uploaded yet.</span>';
  $("#dashboard-body").innerHTML = `<div class="student-tabs" role="tablist" aria-label="Student portal sections">
    <button class="active" type="button" role="tab" aria-selected="true" aria-controls="student-profile-panel" data-student-tab="profile">My details</button>
    <button type="button" role="tab" aria-selected="false" aria-controls="student-courses-panel" data-student-tab="courses">Enrolled courses</button>
  </div>
  <section class="student-panel" id="student-profile-panel" role="tabpanel">
    <section class="dash-card">
      <h3>Personal details</h3>
      <form class="dash-form" id="profile-form">
        <div class="profile-fields">
          <label>Full name<input name="full_name" value="${escapeHtml(data.user.full_name)}" autocomplete="name" required minlength="2" maxlength="160"></label>
          <label>Primary phone<input name="phone" value="${escapeHtml(data.user.phone)}" autocomplete="tel" maxlength="32"></label>
          <label class="wide">Email address<input value="${escapeHtml(data.user.email)}" readonly></label>
          <label class="wide">Address<textarea name="address" maxlength="2000">${escapeHtml(profile.address)}</textarea></label>
          <label>Blood group<select name="blood_group">
            <option value="">Select</option>${["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => `<option value="${group}" ${profile.blood_group === group ? "selected" : ""}>${group}</option>`).join("")}
          </select></label>
          <label>Alternate phone<input name="alternate_phone" value="${escapeHtml(profile.alternate_phone)}" autocomplete="tel" maxlength="32"></label>
          <label class="wide">Educational qualification<input name="educational_qualification" value="${escapeHtml(profile.educational_qualification)}" maxlength="180"></label>
          <label class="wide">Aadhaar number<input name="aadhaar_number" inputmode="numeric" autocomplete="off" placeholder="${profile.aadhaar_masked ? `${escapeHtml(profile.aadhaar_masked)} (leave blank to keep)` : "12-digit number"}" maxlength="20"><small>Optional. Stored as a one-way hash; only the last four digits are displayed.</small></label>
          ${profile.aadhaar_masked ? '<label class="wide profile-clear-aadhaar"><input name="clear_aadhaar" type="checkbox" value="true"> Remove saved Aadhaar number</label>' : ""}
        </div>
        <button class="btn btn-primary" type="submit">Save details</button>
      </form>
    </section>
    <div class="profile-documents">
      <section class="dash-card">
        <h3>Profile photo</h3>${photoPreview}
        <form class="dash-form" id="profile-photo-form">
          <input name="file" type="file" accept="image/jpeg,image/png" required aria-label="Choose profile photo">
          <small>JPEG or PNG · up to 5 MB</small>
          <button class="btn btn-primary" type="submit">${profile.photo_available ? "Update photo" : "Upload photo"}</button>
        </form>
      </section>
      <section class="dash-card">
        <h3>Identity card</h3>${identityLink}
        <form class="dash-form" id="identity-card-form">
          <input name="file" type="file" accept="image/jpeg,image/png" required aria-label="Choose identity card image">
          <small>JPEG or PNG · up to 5 MB</small>
          <button class="btn btn-primary" type="submit">${profile.identity_card_available ? "Update identity card" : "Upload identity card"}</button>
        </form>
      </section>
    </div>
  </section>
  <section class="student-panel" id="student-courses-panel" role="tabpanel" hidden>
    <section class="dash-card">
      <h3>My enrolled courses</h3>
      <div class="enrolled-course-list">${enrollmentList}</div>
    </section>
    <section class="courses-catalog">
      <div class="section-heading"><div><div class="eyebrow">LEARNING</div><h2>Enroll in a course</h2></div></div>
      <div class="course-grid">${availableCourseCards}</div>
    </section>
  </section>`;
  selectStudentTab(tab);
}

async function renderAdmin() {
  const data = await api("/admin/dashboard");
  const courses = await api("/courses");
  const uploadRows = data.uploads.length ? data.uploads.map((upload) => `<div class="dash-row"><div><b>${escapeHtml(upload.title)} · ${escapeHtml(upload.student)}</b><small>${new Date(upload.created_at).toLocaleDateString()}</small></div><a href="${escapeHtml(upload.file_url)}" target="_blank" rel="noopener noreferrer">Open ↗</a></div>`).join("") : "<p>No student documents uploaded.</p>";
  const certificateRows = data.certificates.length ? data.certificates.map((certificate) => `<div class="dash-row"><div><b>${escapeHtml(certificate.title)} · ${escapeHtml(certificate.student)}</b><small>${escapeHtml(certificate.course)}</small></div><a href="${escapeHtml(certificate.file_url)}" target="_blank" rel="noopener noreferrer">Open ↗</a></div>`).join("") : "<p>No certificates issued yet.</p>";
  const profileRows = data.profiles.length ? data.profiles.map((profile) => `
    <div class="dash-row profile-admin-row"><div><b>${escapeHtml(profile.student)}</b><small>${escapeHtml(profile.email)} · ${escapeHtml(profile.phone || "No phone")} · ${escapeHtml(profile.blood_group || "Blood group not provided")}</small>
      <small>${escapeHtml(profile.address || "No address provided")}</small>
      <small>Alternate phone: ${escapeHtml(profile.alternate_phone || "Not provided")} · Qualification: ${escapeHtml(profile.educational_qualification || "Not provided")} · Aadhaar: ${escapeHtml(profile.aadhaar_masked || "Not provided")}</small>
      <div class="profile-admin-links">${profile.photo_available ? `<a href="#" data-private-image="/admin/students/${profile.student_id}/profile-image/photo">View profile photo ↗</a>` : ""}${profile.identity_card_available ? `<a href="#" data-private-image="/admin/students/${profile.student_id}/profile-image/identity-card">View identity card ↗</a>` : ""}</div>
    </div></div>`).join("") : "<p>No student profiles submitted.</p>";
  const enrollmentRows = data.enrollments.length ? data.enrollments.map((entry) => `
    <div class="dash-row"><div><b>${escapeHtml(entry.student)} · ${escapeHtml(entry.course)}</b><small>${escapeHtml(entry.email)}</small><span class="tag">${escapeHtml(entry.status.replace("_", " "))}</span></div>
      <button class="btn btn-quiet" data-complete-enrollment="${entry.id}">${entry.status === "completed" ? "Replace certificate" : "Complete course & upload certificate"}</button>
    </div>`).join("") : "<p>No enrollments yet.</p>";
  const noticeRows = data.notices_list.length ? data.notices_list.map((notice) => {
    noticeStore.set(String(notice.id), notice);
    return `<div class="dash-row"><button class="notice-row-button" type="button" data-notice-open="${escapeHtml(notice.id)}" aria-haspopup="dialog">
      <span class="notice-card-label">OFFICIAL NOTICE</span><b>${escapeHtml(notice.title)}</b>
      <small>${escapeHtml(notice.body.slice(0, 150))}${notice.body.length > 150 ? "…" : ""}</small>
    </button></div>`;
  }).join("") : "<p>No notices published.</p>";
  $("#dashboard-body").innerHTML = `<div class="stat-grid">${Object.entries(data.totals).map(([label, count]) => `<div class="stat-box"><b>${count}</b><span>${escapeHtml(label)}</span></div>`).join("")}</div>
  <div class="admin-tabs"><button class="active" data-admin-tab="overview">Overview</button><button data-admin-tab="courses">Manage courses</button><button data-admin-tab="notice">Post a notice</button><button data-admin-tab="certificate">Upload certificate</button></div>
  <div id="admin-panel"><div class="dash-grid"><section class="dash-card wide"><h3>Students</h3>${data.students.length ? data.students.map((student) => `<div class="dash-row"><div><b>${escapeHtml(student.full_name)}</b><small>${escapeHtml(student.email)} · ${escapeHtml(student.phone || "No phone added")}</small></div><span class="tag">Student</span></div>`).join("") : "<p>No student accounts yet.</p>"}</section>
  <section class="dash-card wide"><h3>Student profiles</h3>${profileRows}</section>
  <section class="dash-card wide"><h3>Enrollments</h3>${enrollmentRows}</section>
  <section class="dash-card wide"><h3>Student documents</h3>${uploadRows}</section><section class="dash-card wide"><h3>Certificates</h3>${certificateRows}</section><section class="dash-card wide"><h3>Notice board</h3>${noticeRows}</section></div></div>`;
  $("#dashboard-body").dataset.students = JSON.stringify(data.students);
  $("#dashboard-body").dataset.enrollments = JSON.stringify(data.enrollments);
  $("#dashboard-body").dataset.courses = JSON.stringify(courses);
  $("#dashboard-body").dataset.certificates = JSON.stringify(data.certificates);
}

function adminForm(tab) {
  const body = $("#admin-panel");
  if (tab === "overview") return renderAdmin();
  if (tab === "notice") {
    body.innerHTML = `<section class="dash-card"><h3>Publish an academy notice</h3><form id="notice-form" class="dash-form"><input name="title" placeholder="Notice title" required minlength="3"><textarea name="body" placeholder="Write the update for students…" required minlength="3"></textarea><button class="btn btn-primary" type="submit">Publish notice <span>↗</span></button></form></section>`;
    return;
  }
  if (tab === "courses") {
    const courses = JSON.parse($("#dashboard-body").dataset.courses || "[]");
    body.innerHTML = `<section class="dash-card course-editor"><h3>Add or update a course</h3>
      <form id="course-form" class="dash-form">
        <input type="hidden" name="course_id">
        <label>Course title<input name="title" required minlength="2" maxlength="180"></label>
        <label>Category<input name="category" required minlength="2" maxlength="100"></label>
        <label>Description<textarea name="description" required minlength="3" maxlength="5000"></textarea></label>
        <div class="course-editor-fields"><label>Duration<input name="duration" required minlength="2" maxlength="80"></label><label>Fee (INR)<input name="price" type="number" min="0" max="100000000" step="1" value="0" required></label></div>
        <div class="course-editor-actions"><button class="btn btn-primary" type="submit">Add course</button><button class="btn btn-quiet" type="button" data-course-reset>Clear</button></div>
      </form>
    </section>
    <section class="dash-card"><h3>Current courses</h3>${courses.length ? courses.map((course) => `
      <div class="dash-row course-admin-row"><div><b>${escapeHtml(course.title)}</b><small>${escapeHtml(course.category)} · ${escapeHtml(course.duration)} · ${money(course.price)}</small></div>
        <div class="course-admin-actions"><button class="btn btn-quiet" data-course-edit="${course.id}">Edit</button><button class="btn btn-danger" data-course-delete="${course.id}">Delete</button></div>
      </div>`).join("") : "<p>No courses available.</p>"}</section>`;
    return;
  }
  const enrollments = JSON.parse($("#dashboard-body").dataset.enrollments || "[]");
  body.innerHTML = `<section class="dash-card"><h3>Complete a course and upload its certificate</h3><form id="certificate-form" class="dash-form">
    <label>Student and course<select name="enrollment_id" required><option value="">Select an enrollment</option>${enrollments.map((entry) => `<option value="${entry.id}">${escapeHtml(entry.student)} — ${escapeHtml(entry.course)} (${escapeHtml(entry.status.replace("_", " "))})</option>`).join("")}</select></label>
    <label>Certificate title<input name="title" required minlength="2" maxlength="180"></label>
    <label>Certificate file<input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" required></label>
    <small>PDF, JPEG or PNG · up to 10 MB</small>
    <button class="btn btn-primary" type="submit" ${enrollments.length ? "" : "disabled"}>Mark complete & upload certificate</button>
  </form></section>`;
}

function activateAdminTab(tab) {
  document.querySelectorAll("[data-admin-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.adminTab === tab);
  });
  adminForm(tab);
}

document.addEventListener("click", async (event) => {
  const noticeButton = event.target.closest("[data-notice-open]");
  if (noticeButton) {
    const notice = noticeStore.get(noticeButton.dataset.noticeOpen);
    if (notice) openNotice(notice, noticeButton);
    else toast("This notice is unavailable. Refresh the page and try again.");
    return;
  }
  if (event.target.closest("[data-notice-close]") || event.target.id === "notice-modal") {
    closeNotice();
    return;
  }
  const privateImageLink = event.target.closest("[data-private-image]");
  if (privateImageLink) {
    event.preventDefault();
    const imageWindow = window.open("about:blank", "_blank");
    if (!imageWindow) {
      toast("Allow pop-ups to view this image.");
      return;
    }
    imageWindow.opener = null;
    try {
      imageWindow.location.href = await loadPrivateImage(privateImageLink.dataset.privateImage);
    } catch (error) {
      imageWindow.close();
      toast(error.message);
    }
    return;
  }
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action) setModalMode(action);
  if (event.target.closest("[data-close]") || event.target.id === "modal") $("#modal").hidden = true;
  const switchTo = event.target.closest("[data-switch]")?.dataset.switch;
  if (switchTo) setModalMode(switchTo);
  const enrollButton = event.target.closest("[data-enroll]");
  if (enrollButton) {
    if (!accessToken) return setModalMode("login");
    try {
      const enrollment = await api(`/enrollments?course_id=${enrollButton.dataset.enroll}`, { method: "POST" });
      openPayment(enrollment);
    } catch (error) { toast(error.message); }
  }
  if (event.target.closest("#logout")) {
    accessToken = ""; currentUser = null; sessionStorage.removeItem("cacprc_token");
    location.reload();
  }
  if (event.target.closest("#go-dashboard")) $("#portal-content").scrollIntoView({ behavior: "smooth" });
  const studentTab = event.target.closest("[data-student-tab]")?.dataset.studentTab;
  if (studentTab) selectStudentTab(studentTab);
  const completionButton = event.target.closest("[data-complete-enrollment]");
  if (completionButton) {
    activateAdminTab("certificate");
    const enrollmentSelect = $("#certificate-form [name=enrollment_id]");
    if (enrollmentSelect) enrollmentSelect.value = completionButton.dataset.completeEnrollment;
  }
  const editCourseButton = event.target.closest("[data-course-edit]");
  if (editCourseButton) {
    const courses = JSON.parse($("#dashboard-body").dataset.courses || "[]");
    const course = courses.find((item) => item.id === Number(editCourseButton.dataset.courseEdit));
    if (course) {
      const form = $("#course-form");
      form.elements.course_id.value = course.id;
      form.elements.title.value = course.title;
      form.elements.category.value = course.category;
      form.elements.description.value = course.description;
      form.elements.duration.value = course.duration;
      form.elements.price.value = course.price;
      form.querySelector('button[type="submit"]').textContent = "Save changes";
      form.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
  if (event.target.closest("[data-course-reset]")) {
    const form = $("#course-form");
    form.reset();
    form.elements.course_id.value = "";
    form.elements.price.value = "0";
    form.querySelector('button[type="submit"]').textContent = "Add course";
  }
  const deleteCourseButton = event.target.closest("[data-course-delete]");
  if (deleteCourseButton && window.confirm("Delete this course? Courses with enrollments or certificates cannot be deleted.")) {
    try {
      await api(`/admin/courses/${deleteCourseButton.dataset.courseDelete}`, { method: "DELETE" });
      toast("Course deleted.");
      await renderAdmin();
      activateAdminTab("courses");
    } catch (error) {
      toast(error.message);
    }
  }
  const tab = event.target.closest("[data-admin-tab]")?.dataset.adminTab;
  if (tab) activateAdminTab(tab);
  if (event.target.closest("#change-password")) showPasswordForm();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!$("#notice-modal").hidden) closeNotice();
  else if (!$("#modal").hidden) $("#modal").hidden = true;
});

function showPasswordForm() {
  $("#modal-title").textContent = "Change password.";
  $("#modal-intro").textContent = "Choose a new password with at least 10 characters.";
  $("#register-fields").hidden = true;
  $("#auth-form").innerHTML = `<label>Current password<input name="current_password" type="password" required></label><label>New password<input name="new_password" type="password" minlength="10" required></label><button class="btn btn-primary modal-submit">Update password <span>↗</span></button>`;
  $("#modal-switch").textContent = "";
  $("#modal-message").textContent = "";
  $("#modal").hidden = false;
}

document.addEventListener("submit", async (event) => {
  if (event.target.id === "auth-form" && !event.target.querySelector("[name=current_password]")) return submitAuth(event);
  if (event.target.id === "profile-form") {
    event.preventDefault();
    try {
      const payload = Object.fromEntries(new FormData(event.target).entries());
      const result = await api("/student/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      currentUser = result.user;
      $("#dashboard-greeting").textContent = `Welcome, ${currentUser.full_name.split(" ")[0]}`;
      toast("Your details have been saved.");
      await renderStudent(studentActiveTab);
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "profile-photo-form" || event.target.id === "identity-card-form") {
    event.preventDefault();
    try {
      const endpoint = event.target.id === "profile-photo-form"
        ? "/student/profile/photo"
        : "/student/profile/identity-card";
      await api(endpoint, { method: "POST", body: new FormData(event.target) });
      toast("Image uploaded successfully.");
      await renderStudent(studentActiveTab);
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "course-form") {
    event.preventDefault();
    const form = new FormData(event.target);
    const courseId = form.get("course_id");
    const payload = Object.fromEntries(form.entries());
    delete payload.course_id;
    payload.price = Number(payload.price);
    try {
      await api(courseId ? `/admin/courses/${courseId}` : "/admin/courses", {
        method: courseId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      toast(courseId ? "Course updated." : "Course added.");
      await renderAdmin();
      activateAdminTab("courses");
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "certificate-form") {
    event.preventDefault();
    const form = new FormData(event.target);
    const enrollmentId = form.get("enrollment_id");
    try {
      await api(`/admin/enrollments/${enrollmentId}/complete`, { method: "POST", body: form });
      toast("Course marked complete and certificate uploaded.");
      await renderAdmin();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "upload-form") {
    event.preventDefault();
    try {
      const endpoint = event.target.id === "upload-form" ? "/student/uploads" : "/admin/certificates";
      await api(endpoint, { method: "POST", body: new FormData(event.target) });
      toast("Upload complete.");
      await loadDashboard();
    } catch (error) { toast(error.message); }
  }
  if (event.target.id === "notice-form") {
    event.preventDefault();
    const form = new FormData(event.target);
    try {
      await api("/admin/notices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: form.get("title"), body: form.get("body") }) });
      toast("Notice published.");
      await renderAdmin();
      await loadPublicNotices();
    } catch (error) { toast(error.message); }
  }
  if (event.target.querySelector("[name=current_password]")) {
    event.preventDefault();
    const form = new FormData(event.target);
    try {
      await api("/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current_password: form.get("current_password"), new_password: form.get("new_password") }) });
      $("#modal").hidden = true;
      restoreAuthForm();
      toast("Password updated.");
    } catch (error) { $("#modal-message").textContent = error.message; }
  }
});

$("#year").textContent = new Date().getFullYear();
restoreAuthForm();
loadCourses();
loadPublicNotices();
if (accessToken) loadDashboard();
