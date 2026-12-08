const $ = (id) => document.getElementById(id);

const hasConfig = () =>
  window.SUPABASE_URL &&
  window.SUPABASE_ANON_KEY &&
  !window.SUPABASE_URL.includes("YOUR_") &&
  !window.SUPABASE_ANON_KEY.includes("YOUR_");

let db, currentUser, profile, activePage = "dashboard";
let servicesCache = [];
let providersCache = [];
let bookingsCache = [];
let paymentsCache = [];
let currentProviderId = null;

const money = n =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 2
  }).format(Number(n || 0));

const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

const initials = s =>
  (s || "U").split(" ").map(x => x[0]).slice(0, 2).join("").toUpperCase();

function toast(msg) {
  const element = $("toast");

  if (!element) {
    console.log(msg);
    return;
  }

  element.textContent = msg;
  element.classList.add("show");

  setTimeout(() => element.classList.remove("show"), 3000);
}

function showAuth() {
  $("appView").classList.add("hidden");
  $("authView").classList.remove("hidden");
}

function showApp() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
}

function dateLabel() {
  return new Intl.DateTimeFormat("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date());
}

async function init() {
  if (!hasConfig()) {
    showAuth();
    toast("Add your Supabase URL and anon key in js/config.js");
  } else {
    db = window.supabase.createClient(
      window.SUPABASE_URL.trim(),
      window.SUPABASE_ANON_KEY.trim()
    );

    try {
      const { data, error } = await db.auth.getSession();

      if (error) throw error;

      if (data.session) {
        await loadSession(data.session.user);
      } else {
        showAuth();
      }
    } catch (error) {
      console.error("Supabase session initialization error:", error);
      showAuth();
      toast("Unable to check login session: " + error.message);
    }

    db.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setTimeout(() => loadSession(session.user), 0);
      } else {
        currentUser = null;
        profile = null;
        currentProviderId = null;
        showAuth();
      }
    });
  }

  $("showRegister").onclick = () => {
    $("loginForm").classList.add("hidden");
    $("registerForm").classList.remove("hidden");
  };

  $("showLogin").onclick = () => {
    $("registerForm").classList.add("hidden");
    $("loginForm").classList.remove("hidden");
  };

  $("loginBtn").onclick = login;
  $("registerBtn").onclick = register;
  $("logoutBtn").onclick = () => db.auth.signOut();

  document.querySelectorAll("[data-close]").forEach(b => {
    b.onclick = () => {
      const dialog = $(b.dataset.close);
      if (dialog) dialog.close();
    };
  });

  $("bookingForm").onsubmit = submitBooking;
  $("paymentForm").onsubmit = savePayment;
  $("feedbackForm").onsubmit = saveFeedback;
  $("todayLabel").textContent = dateLabel();
}

async function login() {
  const email = $("loginEmail").value.trim();
  const password = $("loginPassword").value;

  if (!email || !password) {
    return toast("Enter your email and password.");
  }

  const button = $("loginBtn");
  if (button) button.disabled = true;

  try {
    const { data, error } = await db.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    if (data.user) await loadSession(data.user);

  } catch (error) {
    console.error("HomeEase login error:", error);
    toast("Login failed: " + error.message);
  } finally {
    if (button) button.disabled = false;
  }
}

async function register() {
  const full_name = $("regName").value.trim();
  const email = $("regEmail").value.trim();
  const phone = $("regPhone").value.trim();
  const password = $("regPassword").value;

  if (!full_name || !email || password.length < 8) {
    return toast("Complete the fields. Password must be at least 8 characters.");
  }

  const button = $("registerBtn");
  if (button) button.disabled = true;

  try {
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name,
          phone,
          role: "customer"
        }
      }
    });

    if (error) throw error;

    if (data.session && data.user) {
      await loadSession(data.user);
    } else {
      toast("Account created. Check your email to confirm, then sign in.");
    }

  } catch (error) {
    console.error("HomeEase registration error:", error);
    toast("Registration failed: " + error.message);
  } finally {
    if (button) button.disabled = false;
  }
}

async function loadSession(user) {
  if (!user) {
    currentUser = null;
    profile = null;
    currentProviderId = null;
    showAuth();
    return;
  }

  currentUser = user;

  try {
    const { data, error } = await db
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (error) {
      console.error("HomeEase profile query failed:", error);
      showAuth();
      toast("Profile could not be loaded: " + error.message);
      return;
    }

    if (!data) {
      showAuth();
      toast("No profile found. Check your profile trigger and RLS policy.");
      return;
    }

    profile = data;

    if (!profile.role) {
      showAuth();
      toast("Your profile exists but has no role.");
      return;
    }

    currentProviderId = null;

    showApp();

    $("sideName").textContent = profile.full_name || user.email;
    $("sideRole").textContent = profile.role;
    $("sideAvatar").textContent = initials(profile.full_name);
    $("topAvatar").textContent = initials(profile.full_name);

    buildNav();
    await renderPage("dashboard");

  } catch (error) {
    console.error("Unexpected HomeEase profile loading error:", error);
    showAuth();
    toast("Unable to load your profile: " + (error.message || String(error)));
  }
}

function buildNav() {
  const role = profile.role;
  let links = [["dashboard", "▦", "Dashboard"]];

  if (role === "customer") {
    links.push(
      ["services", "⌂", "Browse services"],
      ["bookings", "▤", "My bookings"],
      ["payments", "₱", "Payments"]
    );
  }

  if (role === "provider") {
    links.push(
      ["bookings", "▤", "Assigned bookings"],
      ["profile", "◎", "My profile"]
    );
  }

  if (role === "admin") {
    links.push(
      ["customers", "♙", "Customers"],
      ["providers", "♧", "Providers"],
      ["services", "⌂", "Services"],
      ["bookings", "▤", "Bookings"],
      ["payments", "₱", "Payments"],
      ["reports", "▥", "Reports"]
    );
  }

  $("sideNav").innerHTML = links.map(([id, icon, label]) =>
    `<button class="nav-item ${activePage === id ? "active" : ""}" data-page="${id}">
      <span class="nav-icon">${icon}</span>
      <span>${label}</span>
    </button>`
  ).join("");

  document.querySelectorAll("[data-page]").forEach(b => {
    b.onclick = () => renderPage(b.dataset.page);
  });
}

async function fetchData() {
  const [s, p, b] = await Promise.all([
    db.from("services")
      .select("*")
      .order("service_name"),

    db.from("service_providers")
      .select("*, profiles(full_name,email,phone)")
      .order("created_at", { ascending: false }),

    db.from("bookings")
      .select("*, services(service_name,price), profiles:customer_id(full_name)")
      .order("created_at", { ascending: false })
  ]);

  if (s.error) throw s.error;
  if (p.error) throw p.error;
  if (b.error) throw b.error;

  servicesCache = s.data || [];
  providersCache = p.data || [];
  bookingsCache = b.data || [];

  const myProvider = providersCache.find(
    provider => String(provider.user_id) === String(currentUser.id)
  );

  currentProviderId = myProvider ? myProvider.id : null;

  console.log("HomeEase provider information:", {
    userId: currentUser.id,
    providerId: currentProviderId,
    providerName: myProvider?.profiles?.full_name,
    bookingsLoaded: bookingsCache.length
  });

  if (profile.role === "provider" && currentProviderId === null) {
    console.warn("No provider record found for this account.");
  }
}

async function renderPage(page) {
  activePage = page;
  buildNav();

  $("pageContent").innerHTML =
    '<div class="empty">Loading workspace…</div>';

  try {
    await fetchData();

    const titles = {
      dashboard: "Dashboard",
      services: "Services",
      bookings: "Bookings",
      payments: "Payments",
      customers: "Customers",
      providers: "Service providers",
      reports: "Reports",
      profile: "My profile"
    };

    $("pageTitle").textContent = titles[page] || "Dashboard";
    $("pageEyebrow").textContent = profile.role.toUpperCase() + " WORKSPACE";

    const render = {
      dashboard,
      services: servicesPage,
      bookings: bookingsPage,
      payments: paymentsPage,
      customers: customersPage,
      providers: providersPage,
      reports: reportsPage,
      profile: profilePage
    };

    if (!render[page]) {
      throw new Error("Unknown page: " + page);
    }

    $("pageContent").innerHTML = await render[page]();
    wirePage(page);

  } catch (e) {
    console.error("HomeEase page loading error:", e);

    $("pageContent").innerHTML = `
      <div class="panel empty">
        <strong>Unable to load data</strong>
        ${esc(e.message)}
        <br><br>
        Check your database permissions and RLS policies.
      </div>`;
  }
}

function stat(label, value, icon, foot = "Updated just now") {
  return `<div class="stat-card">
    <div class="stat-top">
      <span>${label}</span>
      <span class="stat-icon">${icon}</span>
    </div>
    <div class="stat-value">${value}</div>
    <div class="stat-foot">${foot}</div>
  </div>`;
}

function status(s) {
  return `<span class="status ${String(s).toLowerCase().replace(" ", "_")}">${esc(s)}</span>`;
}

function bookingRows(rows) {
  if (!rows.length) {
    return `<tr><td colspan="7">
      <div class="empty">
        <strong>No bookings yet</strong>
        Bookings will appear here when requests are submitted.
      </div>
    </td></tr>`;
  }

  return rows.map(b => `
    <tr>
      <td><b>#${b.id}</b></td>
      <td>${esc(b.services?.service_name || "Service")}</td>
      <td>${esc(b.profiles?.full_name || "Customer")}</td>
      <td>${esc(b.booking_date)} · ${esc(String(b.booking_time || "").slice(0, 5))}</td>
      <td>${status(b.status)}</td>
      <td>${money(b.services?.price)}</td>
      <td>${bookingActions(b)}</td>
    </tr>`
  ).join("");
}

function bookingActions(b) {
  let r = "";

  if (profile.role === "provider" || profile.role === "admin") {
    if (b.status === "pending") {
      r += `<button class="action-btn" data-status="${b.id}" data-value="confirmed">Confirm</button>`;
    }

    if (["confirmed", "in_progress"].includes(b.status)) {
      r += `<button class="action-btn" data-status="${b.id}" data-value="${b.status === "confirmed" ? "in_progress" : "completed"}">
        ${b.status === "confirmed" ? "Start" : "Complete"}
      </button>`;
    }

    if (profile.role === "admin") {
      r += `<button class="action-btn neutral" data-pay="${b.id}" data-price="${b.services?.price || 0}">Payment</button>`;
    }
  }

  if (profile.role === "customer" && b.status === "completed") {
    r += `<button class="action-btn" data-feedback="${b.id}">Rate service</button>`;
  }

  if (["pending", "confirmed"].includes(b.status) && profile.role !== "provider") {
    r += `<button class="action-btn danger" data-status="${b.id}" data-value="cancelled">Cancel</button>`;
  }

  return r || "—";
}

async function dashboard() {
  let rows = bookingsCache;

  if (profile.role === "customer") {
    rows = rows.filter(
      x => String(x.customer_id) === String(currentUser.id)
    );
  }

  if (profile.role === "provider") {
    rows = rows.filter(
      x => String(x.provider_id) === String(currentProviderId)
    );
  }

  let count = rows.length;
  let pending = rows.filter(x => x.status === "pending").length;
  let done = rows.filter(x => x.status === "completed").length;

  let revenue = rows
    .filter(x => x.status === "completed")
    .reduce((a, x) => a + Number(x.services?.price || 0), 0);

  let greeting = profile.full_name?.split(" ")[0] || "there";

  return `
    <div class="welcome-row">
      <div>
        <h2>Good day, ${esc(greeting)} 👋</h2>
        <p>Here’s what’s happening with your home services today.</p>
      </div>

      ${profile.role === "customer"
        ? '<button class="btn btn-primary" data-goto="services">＋ Book a service</button>'
        : ""}
    </div>

    <div class="stats-grid">
      ${stat("Total bookings", count, "▤")}
      ${stat("Pending requests", pending, "◷")}
      ${stat("Completed services", done, "✓")}
      ${stat(profile.role === "admin" ? "Completed service value" : "Service value", money(revenue), "₱")}
    </div>

    <div class="content-grid">
      <section class="panel">
        <div class="panel-head">
          <div>
            <h3>Recent bookings</h3>
            <p>Latest activity across your account</p>
          </div>
          <button class="text-link" data-goto="bookings">View all →</button>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th><th>Service</th><th>Customer</th>
                <th>Schedule</th><th>Status</th><th>Price</th><th>Action</th>
              </tr>
            </thead>
            <tbody>${bookingRows(rows.slice(0, 5))}</tbody>
          </table>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <h3>${profile.role === "customer" ? "Popular services" : "Service providers"}</h3>
            <p>${profile.role === "customer" ? "Find help for your home" : "Provider directory"}</p>
          </div>
        </div>

        ${profile.role === "customer"
          ? servicesCache.slice(0, 4).map(s => `
            <div class="provider-row">
              <div class="stat-icon">${serviceIcon(s.service_name)}</div>
              <div class="person-cell">
                <div>${esc(s.service_name)}</div>
                <small>${money(s.price)}</small>
              </div>
              <button class="action-btn" data-book="${s.id}">Book</button>
            </div>
          `).join("")
          : providersCache.slice(0, 5).map(p => `
            <div class="provider-row">
              <div class="tiny-avatar">${initials(p.profiles?.full_name)}</div>
              <div class="person-cell">
                <div>${esc(p.profiles?.full_name || "Provider")}</div>
                <small>${esc(p.specialization || "Home service professional")}</small>
              </div>
              ${status(p.availability_status)}
            </div>
          `).join("")
        }
      </section>
    </div>`;
}

function serviceIcon(n) {
  let s = (n || "").toLowerCase();

  return s.includes("clean") ? "🧹"
    : s.includes("plumb") ? "🔧"
    : s.includes("electric") ? "💡"
    : s.includes("appliance") ? "🛠️"
    : s.includes("garden") ? "🌿"
    : s.includes("paint") ? "🖌️"
    : "🏠";
}

async function servicesPage() {
  let canManage = profile.role === "admin";

  return `
    <div class="welcome-row">
      <div>
        <h2>${canManage ? "Manage service listings" : "Find the right help for your home"}</h2>
        <p>${canManage
          ? "Add, update or deactivate home services."
          : "Choose a service and a professional that fits your schedule."}
        </p>
      </div>

      ${canManage
        ? '<button class="btn btn-primary" id="addService">＋ Add service</button>'
        : ""}
    </div>

    <div class="service-grid">
      ${servicesCache.map(s => `
        <article class="service-card">
          <div class="service-art">${serviceIcon(s.service_name)}</div>

          <div class="service-info">
            <h3>${esc(s.service_name)}</h3>
            <p>${esc(s.description || "Professional home service at your convenience.")}</p>

            <div class="service-meta">
              <span class="price">${money(s.price)}</span>
              ${status(s.status)}
            </div>

            ${profile.role === "customer"
              ? `<button class="btn btn-primary full" data-book="${esc(s.id)}" type="button">
                  Book this service →
                </button>`
              : canManage
                ? `<button class="action-btn" data-editservice="${esc(s.id)}" type="button">Edit</button>
                   <button class="action-btn danger" data-deactivate="${esc(s.id)}" type="button">
                     ${s.status === "active" ? "Deactivate" : "Activate"}
                   </button>`
                : ""}
          </div>
        </article>
      `).join("") || '<div class="empty">No services available.</div>'}
    </div>`;
}

async function bookingsPage() {
  let rows = bookingsCache;

  if (profile.role === "customer") {
    rows = rows.filter(
      x => String(x.customer_id) === String(currentUser.id)
    );
  }

  if (profile.role === "provider") {
    rows = rows.filter(
      x => String(x.provider_id) === String(currentProviderId)
    );
  }

  return `
    <div class="welcome-row">
      <div>
        <h2>${profile.role === "customer" ? "Your service requests" : "Booking management"}</h2>
        <p>Track appointment schedules and service progress.</p>
      </div>

      ${profile.role === "customer"
        ? '<button class="btn btn-primary" data-goto="services">＋ New booking</button>'
        : ""}
    </div>

    <section class="panel">
      <div class="toolbar">
        <input id="bookingSearch" placeholder="Search service or customer…">

        <select id="statusFilter">
          <option value="">All statuses</option>
          <option>pending</option>
          <option>confirmed</option>
          <option>in_progress</option>
          <option>completed</option>
          <option>cancelled</option>
        </select>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th><th>Service</th><th>Customer</th>
              <th>Schedule</th><th>Status</th><th>Price</th><th>Action</th>
            </tr>
          </thead>
          <tbody id="bookingTable">${bookingRows(rows)}</tbody>
        </table>
      </div>
    </section>`;
}

/* PAYMENT RECORDS */

async function paymentsPage() {
  const { data, error } = await db.from("payments")
    .select("*, bookings(id, customer_id, services(service_name))")
    .order("created_at", { ascending: false });

  if (error) throw error;

  paymentsCache = data || [];

  if (profile.role === "customer") {
    paymentsCache = paymentsCache.filter(p => {
      const booking = Array.isArray(p.bookings) ? p.bookings[0] : p.bookings;
      return String(booking?.customer_id) === String(currentUser.id);
    });
  }

  return `
    <div class="welcome-row">
      <div>
        <h2>Payment records</h2>
        <p>${profile.role === "admin"
          ? "View, search, update payment status, and print receipts."
          : "View your recorded service payments and receipts."}
        </p>
      </div>
    </div>

    <section class="panel">
      <div class="toolbar">
        <input id="paymentSearch" type="search"
          placeholder="Search receipt, booking, service, or method…">
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Booking</th>
              <th>Service</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Status</th>
              <th>Date</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="paymentTable">
            ${paymentRows(paymentsCache)}
          </tbody>
        </table>
      </div>
    </section>`;
}

function paymentBooking(payment) {
  return Array.isArray(payment.bookings)
    ? payment.bookings[0]
    : payment.bookings;
}

function paymentRows(rows) {
  if (!rows.length) {
    return `<tr><td colspan="8">
      <div class="empty">No payment records found.</div>
    </td></tr>`;
  }

  return rows.map(p => {
    const booking = paymentBooking(p);
    const service = Array.isArray(booking?.services)
      ? booking.services[0]
      : booking?.services;

    return `
      <tr>
        <td>${esc(p.receipt_no || "—")}</td>
        <td>#${esc(p.booking_id)}</td>
        <td>${esc(service?.service_name || "Service")}</td>
        <td>${money(p.amount)}</td>
        <td>${esc(p.payment_method || "—")}</td>
        <td>${status(p.payment_status || "Pending")}</td>
        <td>${esc(p.transaction_date || "—")}</td>
        <td>
          <button class="action-btn" type="button"
            data-viewpayment="${esc(p.id)}">View</button>
          <button class="action-btn neutral" type="button"
            data-printpayment="${esc(p.id)}">Print</button>
          ${profile.role === "admin" ? `
            <select class="payment-status-select"
              aria-label="Update payment status"
              data-paymentstatus="${esc(p.id)}">
              <option value="Pending" ${p.payment_status === "Pending" ? "selected" : ""}>Pending</option>
              <option value="Paid" ${p.payment_status === "Paid" ? "selected" : ""}>Paid</option>
              <option value="Refunded" ${p.payment_status === "Refunded" ? "selected" : ""}>Refunded</option>
            </select>
          ` : ""}
        </td>
      </tr>`;
  }).join("");
}

function filterPayments() {
  const search = ($("paymentSearch")?.value || "").trim().toLowerCase();

  const filtered = paymentsCache.filter(p => {
    const booking = paymentBooking(p);
    const service = Array.isArray(booking?.services)
      ? booking.services[0]
      : booking?.services;

    const searchable = [
      p.receipt_no,
      p.booking_id,
      service?.service_name,
      p.amount,
      p.payment_method,
      p.payment_status,
      p.transaction_date
    ].join(" ").toLowerCase();

    return searchable.includes(search);
  });

  $("paymentTable").innerHTML = paymentRows(filtered);
  bindPaymentActions();
}

function bindPaymentActions() {
  document.querySelectorAll("[data-viewpayment]").forEach(button => {
    button.onclick = () => viewPayment(button.dataset.viewpayment);
  });

  document.querySelectorAll("[data-printpayment]").forEach(button => {
    button.onclick = () => printPayment(button.dataset.printpayment);
  });

  document.querySelectorAll("[data-paymentstatus]").forEach(select => {
    select.onchange = () =>
      updatePaymentStatus(select.dataset.paymentstatus, select.value, select);
  });
}

function viewPayment(id) {
  const p = paymentsCache.find(item => String(item.id) === String(id));
  if (!p) return toast("Payment record not found.");

  const booking = paymentBooking(p);
  const service = Array.isArray(booking?.services)
    ? booking.services[0]
    : booking?.services;

  alert(
    "PAYMENT DETAILS\n\n" +
    "Receipt: " + (p.receipt_no || "—") + "\n" +
    "Booking: #" + p.booking_id + "\n" +
    "Service: " + (service?.service_name || "Service") + "\n" +
    "Amount: " + money(p.amount) + "\n" +
    "Method: " + (p.payment_method || "—") + "\n" +
    "Status: " + (p.payment_status || "Pending") + "\n" +
    "Date: " + (p.transaction_date || "—")
  );
}

async function updatePaymentStatus(id, newStatus, selectElement) {
  if (profile?.role !== "admin") {
    return toast("Only administrators can update payment status.");
  }

  const allowedStatuses = ["Pending", "Paid", "Refunded"];
  if (!allowedStatuses.includes(newStatus)) {
    return toast("Invalid payment status.");
  }

  const payment = paymentsCache.find(item => String(item.id) === String(id));
  if (!payment) return toast("Payment record not found.");

  const previousStatus = payment.payment_status;

  if (previousStatus === newStatus) return;

  if (!confirm(`Change payment status from "${previousStatus || "Pending"}" to "${newStatus}"?`)) {
    if (selectElement) selectElement.value = previousStatus || "Pending";
    return;
  }

  if (selectElement) selectElement.disabled = true;

  try {
    const { error } = await db.from("payments")
      .update({ payment_status: newStatus })
      .eq("id", id);

    if (error) throw error;

    payment.payment_status = newStatus;
    toast("Payment status updated successfully.");

    const currentSearch = $("paymentSearch")?.value || "";
    if ($("paymentSearch")) $("paymentSearch").value = currentSearch;
    if ($("paymentTable")) filterPayments();

  } catch (error) {
    console.error("Payment status update error:", error);
    toast("Unable to update payment status: " + error.message);
    if (selectElement) selectElement.value = previousStatus || "Pending";

  } finally {
    if (selectElement) selectElement.disabled = false;
  }
}

function printPayment(id) {
  const p = paymentsCache.find(item => String(item.id) === String(id));
  if (!p) return toast("Payment record not found.");

  const booking = paymentBooking(p);
  const service = Array.isArray(booking?.services)
    ? booking.services[0]
    : booking?.services;

  const receiptWindow = window.open("", "_blank", "width=700,height=700");
  if (!receiptWindow) {
    return toast("Please allow pop-ups to print the receipt.");
  }

  const receipt = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>HomeEase Receipt - ${esc(p.receipt_no || p.id)}</title>
      <meta charset="UTF-8">
      <style>
        body { font-family: Arial, sans-serif; padding: 35px; color: #222; }
        .receipt { max-width: 520px; margin: auto; border: 1px solid #ddd; padding: 28px; }
        h1 { margin: 0 0 6px; text-align: center; }
        .subtitle { text-align: center; color: #666; margin-bottom: 28px; }
        .line { display: flex; justify-content: space-between; gap: 20px; padding: 10px 0; border-bottom: 1px solid #eee; }
        .total { font-size: 20px; font-weight: bold; }
        .footer { margin-top: 28px; text-align: center; color: #666; font-size: 12px; }
        @media print { body { padding: 0; } .receipt { border: 0; } }
      </style>
    </head>
    <body>
      <div class="receipt">
        <h1>HomeEase</h1>
        <div class="subtitle">Payment Receipt</div>
        <div class="line"><span>Receipt No.</span><strong>${esc(p.receipt_no || "—")}</strong></div>
        <div class="line"><span>Booking</span><strong>#${esc(p.booking_id)}</strong></div>
        <div class="line"><span>Service</span><strong>${esc(service?.service_name || "Service")}</strong></div>
        <div class="line"><span>Payment Method</span><strong>${esc(p.payment_method || "—")}</strong></div>
        <div class="line"><span>Payment Status</span><strong>${esc(p.payment_status || "Pending")}</strong></div>
        <div class="line"><span>Date</span><strong>${esc(p.transaction_date || "—")}</strong></div>
        <div class="line total"><span>Amount Paid</span><strong>${money(p.amount)}</strong></div>
        <div class="footer">Thank you for choosing HomeEase.</div>
      </div>
      <script>
        window.onload = () => {
          window.print();
        };
      <\/script>
    </body>
    </html>`;

  receiptWindow.document.open();
  receiptWindow.document.write(receipt);
  receiptWindow.document.close();
}

async function customersPage() {
  let { data, error } = await db.from("profiles")
    .select("*")
    .eq("role", "customer")
    .order("created_at", { ascending: false });

  if (error) throw error;

  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h3>Registered customers</h3>
          <p>Customer accounts in the system</p>
        </div>
        <span class="status">${data.length} accounts</span>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Customer</th><th>Email</th><th>Phone</th><th>Joined</th></tr>
          </thead>
          <tbody>
            ${data.map(x => `
              <tr>
                <td>
                  <div class="person-cell">
                    <div class="tiny-avatar">${initials(x.full_name)}</div>
                    ${esc(x.full_name)}
                  </div>
                </td>
                <td>${esc(x.email)}</td>
                <td>${esc(x.phone || "—")}</td>
                <td>${new Date(x.created_at).toLocaleDateString()}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>`;
}

/* PROVIDER MANAGEMENT PAGE */

async function providersPage() {
  return `
    <div class="welcome-row">
      <div>
        <h2>Service provider directory</h2>
        <p>Add providers, edit their information, and manage availability.</p>
      </div>
      <button class="btn btn-primary" id="addProvider" type="button">
        ＋ Add provider
      </button>
    </div>

    <section class="panel">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Provider</th>
              <th>Email</th>
              <th>Phone</th>
              <th>Specialization</th>
              <th>Availability</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${providersCache.map(p => `
              <tr>
                <td>
                  <div class="person-cell">
                    <div class="tiny-avatar">${initials(p.profiles?.full_name)}</div>
                    ${esc(p.profiles?.full_name || "Provider")}
                  </div>
                </td>
                <td>${esc(p.profiles?.email || "")}</td>
                <td>${esc(p.profiles?.phone || "—")}</td>
                <td>${esc(p.specialization || "—")}</td>
                <td>${status(p.availability_status)}</td>
                <td>
                  <button class="action-btn"
                    type="button"
                    data-editprovider="${esc(p.id)}">
                    Edit
                  </button>

                  <button class="action-btn"
                    type="button"
                    data-availability="${esc(p.id)}"
                    data-value="${p.availability_status === "available" ? "unavailable" : "available"}">
                    Set ${p.availability_status === "available" ? "unavailable" : "available"}
                  </button>
                </td>
              </tr>
            `).join("") || '<tr><td colspan="6">No providers registered.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>

    <!-- ADD PROVIDER DIALOG -->
    <dialog id="addProviderDialog">
      <form id="addProviderForm" class="dialog-form">
        <h2>Add new provider</h2>
        <p>Create a provider login account and provider profile.</p>

        <label>
          Full name
          <input
            id="newProviderName"
            type="text"
            maxlength="100"
            placeholder="Enter full name"
            required>
        </label>

        <label>
          Email address
          <input
            id="newProviderEmail"
            type="email"
            placeholder="provider@example.com"
            required>
        </label>

        <label>
          Phone number
          <input
            id="newProviderPhone"
            type="tel"
            placeholder="Enter phone number">
        </label>

        <label>
          Temporary password
          <input
            id="newProviderPassword"
            type="password"
            minlength="8"
            placeholder="At least 8 characters"
            required>
        </label>

        <label>
          Specialization
          <input
            id="newProviderSpecialization"
            type="text"
            maxlength="100"
            placeholder="e.g. Plumbing"
            required>
        </label>

        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" data-close="addProviderDialog">
            Cancel
          </button>
          <button class="btn btn-primary" id="createProviderButton" type="submit">
            Create provider
          </button>
        </div>
      </form>
    </dialog>

    <!-- EDIT PROVIDER DIALOG -->
    <dialog id="editProviderDialog">
      <form id="editProviderForm" class="dialog-form">
        <h2>Edit provider</h2>
        <p>Update the provider's information.</p>

        <input id="editProviderId" type="hidden">

        <label>
          Full name
          <input
            id="editProviderName"
            type="text"
            maxlength="100"
            required>
        </label>

        <label>
          Email address
          <input
            id="editProviderEmail"
            type="email"
            disabled>
        </label>

        <label>
          Phone number
          <input
            id="editProviderPhone"
            type="tel">
        </label>

        <label>
          Specialization
          <input
            id="editProviderSpecialization"
            type="text"
            maxlength="100"
            required>
        </label>

        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" data-close="editProviderDialog">
            Cancel
          </button>
          <button class="btn btn-primary" id="saveProviderButton" type="submit">
            Save changes
          </button>
        </div>
      </form>
    </dialog>`;
}

async function reportsPage() {
  let paid = await db.from("payments").select("amount,payment_status");

  if (paid.error) throw paid.error;

  let revenue = (paid.data || [])
    .filter(x => x.payment_status === "Paid")
    .reduce((a, x) => a + Number(x.amount), 0);

  let total = bookingsCache.length;
  let done = bookingsCache.filter(x => x.status === "completed").length;

  let counts = ["pending", "confirmed", "in_progress", "completed", "cancelled"]
    .map(s => `
      <div class="provider-row">
        <div class="person-cell">${s.replace("_", " ")}</div>
        <b>${bookingsCache.filter(x => x.status === s).length}</b>
      </div>
    `).join("");

  return `
    <div class="welcome-row">
      <div>
        <h2>System reports</h2>
        <p>Overview of bookings, services and recorded payments.</p>
      </div>
      <button class="btn btn-ghost" id="printReport">
        Print report
      </button>
    </div>

    <div class="stats-grid">
      ${stat("Total bookings", total, "▤")}
      ${stat("Completed bookings", done, "✓")}
      ${stat("Active services", servicesCache.filter(s => s.status === "active").length, "⌂")}
      ${stat("Recorded revenue", money(revenue), "₱")}
    </div>

    <div class="content-grid">
      <section class="panel">
        <div class="panel-head"><h3>Booking status summary</h3></div>
        ${counts}
      </section>

      <section class="panel">
        <div class="panel-head"><h3>Service catalog</h3></div>
        ${servicesCache.map(s => `
          <div class="provider-row">
            <div class="person-cell">${esc(s.service_name)}</div>
            <b>${money(s.price)}</b>
          </div>
        `).join("")}
      </section>
    </div>`;
}

async function profilePage() {
  return `
    <section class="panel" style="max-width:600px">
      <div class="panel-head">
        <div>
          <h3>Account information</h3>
          <p>Your HomeEase account details</p>
        </div>
      </div>

      <label>Full name
        <input id="profileName" value="${esc(profile.full_name)}">
      </label>

      <label>Email
        <input value="${esc(profile.email)}" disabled>
      </label>

      <label>Phone
        <input id="profilePhone" value="${esc(profile.phone || "")}">
      </label>

      <label>Address
        <input id="profileAddress" value="${esc(profile.address || "")}">
      </label>

      <button class="btn btn-primary" id="saveProfile">Save changes</button>
    </section>`;
}

/* PAGE EVENT HANDLERS */

function wirePage(page) {
  document.querySelectorAll("[data-goto]").forEach(b => {
    b.onclick = () => renderPage(b.dataset.goto);
  });

  document.querySelectorAll("[data-book]").forEach(b => {
    b.onclick = async (event) => {
      event.preventDefault();
      await openBooking(b.dataset.book);
    };
  });

  document.querySelectorAll("[data-status]").forEach(b => {
    b.onclick = () => updateBooking(b.dataset.status, b.dataset.value);
  });

  document.querySelectorAll("[data-pay]").forEach(b => {
    b.onclick = () => {
      $("paymentBookingId").value = b.dataset.pay;
      $("paymentAmount").value = b.dataset.price;
      $("recordPaymentDialog").showModal();
    };
  });

  document.querySelectorAll("[data-feedback]").forEach(b => {
    b.onclick = () => {
      $("feedbackBookingId").value = b.dataset.feedback;
      $("feedbackDialog").showModal();
    };
  });

  document.querySelectorAll("[data-availability]").forEach(b => {
    b.onclick = () => updateAvailability(b.dataset.availability, b.dataset.value);
  });

  document.querySelectorAll("[data-editprovider]").forEach(b => {
    b.onclick = () => openEditProvider(b.dataset.editprovider);
  });

  // Dynamic dialog close buttons
  document.querySelectorAll("#pageContent [data-close]").forEach(b => {
    b.onclick = () => {
      const dialog = $(b.dataset.close);
      if (dialog) dialog.close();
    };
  });

  if ($("bookingSearch")) {
    $("bookingSearch").oninput = filterBookings;
    $("statusFilter").onchange = filterBookings;
  }

  if ($("paymentSearch")) {
    $("paymentSearch").oninput = filterPayments;
    bindPaymentActions();
  }

  if ($("addService")) $("addService").onclick = addService;

  if ($("addProvider")) {
    $("addProvider").onclick = () => {
      $("addProviderForm").reset();
      $("addProviderDialog").showModal();
    };
  }

  if ($("addProviderForm")) {
    $("addProviderForm").onsubmit = createProvider;
  }

  if ($("editProviderForm")) {
    $("editProviderForm").onsubmit = saveProviderEdit;
  }

  if ($("saveProfile")) $("saveProfile").onclick = saveProfile;

  if ($("printReport")) {
    $("printReport").onclick = () => window.print();
  }

  document.querySelectorAll("[data-deactivate]").forEach(b => {
    b.onclick = () => toggleService(b.dataset.deactivate);
  });

  document.querySelectorAll("[data-editservice]").forEach(b => {
    b.onclick = () => editService(b.dataset.editservice);
  });
}

/* CREATE PROVIDER USING THE SUPABASE EDGE FUNCTION */

async function createProvider(e) {
  e.preventDefault();

  if (profile?.role !== "admin") {
    return toast("Only administrators can create provider accounts.");
  }

  const full_name = $("newProviderName").value.trim();
  const email = $("newProviderEmail").value.trim().toLowerCase();
  const phone = $("newProviderPhone").value.trim();
  const password = $("newProviderPassword").value;
  const specialization = $("newProviderSpecialization").value.trim();

  if (!full_name || !email || !password || !specialization) {
    return toast("Please complete all required provider fields.");
  }

  if (password.length < 8) {
    return toast("Password must contain at least 8 characters.");
  }

  const button = $("createProviderButton");
  button.disabled = true;
  button.textContent = "Creating...";

  try {
    const { data, error } = await db.functions.invoke("create-provider", {
      body: {
        full_name,
        email,
        phone,
        password,
        specialization
      }
    });

    if (error) {
      let message = error.message || "Unable to create provider.";

      if (error.context && typeof error.context.json === "function") {
        try {
          const responseBody = await error.context.json();
          message = responseBody.error || responseBody.message || message;
        } catch (_) {
          // Keep the original error message.
        }
      }

      throw new Error(message);
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    $("addProviderDialog").close();
    $("addProviderForm").reset();

    toast("Provider account created successfully.");

    await renderPage("providers");

  } catch (error) {
    console.error("HomeEase create provider error:", error);
    toast("Could not create provider: " + error.message);

  } finally {
    if ($("createProviderButton")) {
      $("createProviderButton").disabled = false;
      $("createProviderButton").textContent = "Create provider";
    }
  }
}

/* OPEN EDIT PROVIDER FORM */

function openEditProvider(id) {
  const provider = providersCache.find(
    p => String(p.id) === String(id)
  );

  if (!provider) {
    return toast("Provider not found.");
  }

  const providerProfile = Array.isArray(provider.profiles)
    ? provider.profiles[0]
    : provider.profiles;

  $("editProviderId").value = provider.id;
  $("editProviderName").value = providerProfile?.full_name || "";
  $("editProviderEmail").value = providerProfile?.email || "";
  $("editProviderPhone").value = providerProfile?.phone || "";
  $("editProviderSpecialization").value = provider.specialization || "";

  $("editProviderDialog").showModal();
}

/* SAVE PROVIDER EDITS */

async function saveProviderEdit(e) {
  e.preventDefault();

  if (profile?.role !== "admin") {
    return toast("Only administrators can edit providers.");
  }

  const id = $("editProviderId").value;

  const provider = providersCache.find(
    p => String(p.id) === String(id)
  );

  if (!provider) {
    return toast("Provider record not found.");
  }

  const full_name = $("editProviderName").value.trim();
  const phone = $("editProviderPhone").value.trim();
  const specialization = $("editProviderSpecialization").value.trim();

  if (!full_name || !specialization) {
    return toast("Name and specialization are required.");
  }

  const button = $("saveProviderButton");
  button.disabled = true;
  button.textContent = "Saving...";

  try {
    // Update provider specialization.
    const { error: providerError } = await db
      .from("service_providers")
      .update({ specialization })
      .eq("id", id);

    if (providerError) throw providerError;

    // Update the linked profile information.
    const { error: profileError } = await db
      .from("profiles")
      .update({
        full_name,
        phone: phone || null
      })
      .eq("id", provider.user_id);

    if (profileError) {
      throw new Error(
        "Specialization was updated, but profile update failed: " +
        profileError.message
      );
    }

    $("editProviderDialog").close();

    toast("Provider information updated successfully.");

    await renderPage("providers");

  } catch (error) {
    console.error("HomeEase edit provider error:", error);
    toast("Unable to update provider: " + error.message);

  } finally {
    if ($("saveProviderButton")) {
      $("saveProviderButton").disabled = false;
      $("saveProviderButton").textContent = "Save changes";
    }
  }
}

/* BOOKING SEARCH */

function filterBookings() {
  let q = $("bookingSearch").value.toLowerCase();
  let s = $("statusFilter").value;

  let rows = bookingsCache.filter(b => {
    let correctUser =
      profile.role === "admin" ||
      (
        profile.role === "provider" &&
        String(b.provider_id) === String(currentProviderId)
      ) ||
      (
        profile.role === "customer" &&
        String(b.customer_id) === String(currentUser.id)
      );

    let correctStatus = !s || b.status === s;

    let searchText =
      `${b.services?.service_name || ""} ${b.profiles?.full_name || ""} ${b.id}`
        .toLowerCase();

    return correctUser && correctStatus && searchText.includes(q);
  });

  $("bookingTable").innerHTML = bookingRows(rows);
  wirePage("bookings");
}

/* BOOKING FORM */

async function openBooking(serviceId) {
  try {
    const service = servicesCache.find(
      item => String(item.id) === String(serviceId)
    );

    if (!service) {
      toast("Service not found. Please refresh the page and try again.");
      return;
    }

    const availableProviders = providersCache.filter(
      provider =>
        String(provider.availability_status || "").trim().toLowerCase() === "available"
    );

    if (availableProviders.length === 0) {
      toast("No available providers right now. Please try again later.");
      return;
    }

    $("bookingServiceId").value = service.id;

    $("bookingProvider").innerHTML = availableProviders.map(provider =>
      `<option value="${esc(provider.id)}">
        ${esc(provider.profiles?.full_name || "Provider")} —
        ${esc(provider.specialization || "Professional")}
      </option>`
    ).join("");

    $("bookingDate").min = new Date().toISOString().slice(0, 10);

    const dialog = $("bookingDialog");

    if (!dialog) {
      toast("Booking form could not be opened. Please check index.html.");
      return;
    }

    dialog.showModal();

  } catch (error) {
    console.error("HomeEase booking form error:", error);
    toast("Unable to open booking form: " + error.message);
  }
}

async function submitBooking(e) {
  e.preventDefault();

  const payload = {
    customer_id: currentUser.id,
    provider_id: Number($("bookingProvider").value),
    service_id: Number($("bookingServiceId").value),
    booking_date: $("bookingDate").value,
    booking_time: $("bookingTime").value,
    service_address: $("bookingAddress").value.trim(),
    notes: $("bookingNotes").value.trim()
  };

  const { error } = await db.rpc("create_booking", payload);

  if (error) {
    console.error("HomeEase booking submission error:", error);
    return toast(error.message);
  }

  $("bookingDialog").close();
  $("bookingForm").reset();

  toast("Booking request submitted!");
  renderPage("bookings");
}

async function updateBooking(id, next) {
  const { error } = await db.from("bookings")
    .update({ status: next })
    .eq("id", id);

  if (error) {
    console.error("Booking status update error:", error);
    return toast(error.message);
  }

  toast("Booking status updated.");
  renderPage(activePage);
}

async function savePayment(e) {
  e.preventDefault();

  const id = $("paymentBookingId").value;

  const { error } = await db.from("payments").insert({
    booking_id: id,
    amount: Number($("paymentAmount").value),
    payment_method: $("paymentMethod").value,
    payment_status: $("paymentStatus").value,
    transaction_date: new Date().toISOString().slice(0, 10),
    receipt_no: "HE-" + Date.now()
  });

  if (error) return toast(error.message);

  $("recordPaymentDialog").close();
  toast("Payment record saved.");
  renderPage("payments");
}

async function saveFeedback(e) {
  e.preventDefault();

  const { error } = await db.from("feedback").insert({
    booking_id: $("feedbackBookingId").value,
    customer_id: currentUser.id,
    rating: Number($("feedbackRating").value),
    comments: $("feedbackComments").value,
    feedback_date: new Date().toISOString().slice(0, 10)
  });

  if (error) return toast(error.message);

  $("feedbackDialog").close();
  toast("Thank you for your feedback!");
  renderPage("bookings");
}

async function updateAvailability(id, value) {
  const { error } = await db.from("service_providers")
    .update({ availability_status: value })
    .eq("id", id);

  if (error) return toast(error.message);

  toast("Availability updated.");
  renderPage("providers");
}

async function saveProfile() {
  const { error } = await db.from("profiles")
    .update({
      full_name: $("profileName").value.trim(),
      phone: $("profilePhone").value.trim(),
      address: $("profileAddress").value.trim()
    })
    .eq("id", currentUser.id);

  if (error) return toast(error.message);

  toast("Profile updated.");
  loadSession(currentUser);
}

async function addService() {
  const name = prompt("Service name (e.g. House Cleaning):");
  if (!name) return;

  const description = prompt("Short service description:") || "";
  const price = Number(prompt("Price in PHP:", "500"));

  if (!Number.isFinite(price) || price < 0) {
    return toast("Enter a valid price.");
  }

  const { error } = await db.from("services").insert({
    service_name: name,
    description,
    price,
    status: "active"
  });

  if (error) return toast(error.message);

  toast("Service added.");
  renderPage("services");
}

async function editService(id) {
  const s = servicesCache.find(x => String(x.id) === String(id));
  if (!s) return toast("Service not found.");

  const name = prompt("Service name:", s.service_name);
  if (!name) return;

  const price = Number(prompt("Price in PHP:", s.price));
  if (!Number.isFinite(price)) return;

  const { error } = await db.from("services")
    .update({ service_name: name, price })
    .eq("id", id);

  if (error) return toast(error.message);

  toast("Service updated.");
  renderPage("services");
}

async function toggleService(id) {
  const s = servicesCache.find(x => String(x.id) === String(id));
  if (!s) return toast("Service not found.");

  const { error } = await db.from("services")
    .update({ status: s.status === "active" ? "inactive" : "active" })
    .eq("id", id);

  if (error) return toast(error.message);

  toast("Service status updated.");
  renderPage("services");
}

document.addEventListener("DOMContentLoaded", init);