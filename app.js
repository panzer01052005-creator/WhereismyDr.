const searchInput = document.querySelector("#doctor-search");
const locationInput = document.querySelector("#location-search");
const doctorCards = [...document.querySelectorAll(".doctor-card")];
const emptyState = document.querySelector("#empty-state");
const profileDialog = document.querySelector("#profile-dialog");
const bookingDialog = document.querySelector("#booking-dialog");

const doctorProfiles = {
  aanya: { name: "Dr. Aanya Mehta", specialty: "Dermatology", focus: "Skin, hair & wellness", location: "Meerut", experience: "Demo profile — experience to be verified", about: "A sample profile for the WhereismyDr. homepage. Replace this content with verified qualifications, clinic details, services and availability from your doctor database.", image: "https://images.unsplash.com/photo-1594824476967-48c8b964273f?auto=format&fit=crop&w=700&q=80" },
  rohan: { name: "Dr. Rohan Kapoor", specialty: "Cardiology", focus: "Heart & cardiovascular care", location: "Meerut", experience: "Demo profile — experience to be verified", about: "A sample profile for the WhereismyDr. homepage. Replace this content with verified qualifications, clinic details, services and availability from your doctor database.", image: "https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&w=700&q=80" },
  sara: { name: "Dr. Sara Khan", specialty: "Dental care", focus: "Family & cosmetic dentistry", location: "Meerut", experience: "Demo profile — experience to be verified", about: "A sample profile for the WhereismyDr. homepage. Replace this content with verified qualifications, clinic details, services and availability from your doctor database.", image: "https://images.unsplash.com/photo-1551076805-e1869033e561?auto=format&fit=crop&w=700&q=80" }
};

function filterDoctors(query = searchInput.value, location = locationInput.value) {
  const term = query.trim().toLowerCase();
  const place = location.trim().toLowerCase();
  let visible = 0;
  doctorCards.forEach((card) => {
    const searchable = [card.dataset.name, card.dataset.specialty, card.querySelector(".doctor-info p")?.textContent].join(" ").toLowerCase();
    const matchesTerm = !term || searchable.includes(term);
    const matchesPlace = !place || card.dataset.location.toLowerCase().includes(place);
    const show = matchesTerm && matchesPlace;
    card.hidden = !show;
    if (show) visible += 1;
  });
  emptyState.hidden = visible !== 0;
  document.querySelector("#doctors").scrollIntoView({ behavior: "smooth", block: "start" });
}

document.querySelector("#search-button").addEventListener("click", () => filterDoctors());
[searchInput, locationInput].forEach((input) => input.addEventListener("keydown", (event) => {
  if (event.key === "Enter") filterDoctors();
}));
document.querySelectorAll("[data-query]").forEach((button) => {
  button.addEventListener("click", () => {
    searchInput.value = button.dataset.query;
    locationInput.value = "";
    filterDoctors();
  });
});
document.querySelectorAll("[data-specialty]").forEach((button) => {
  button.addEventListener("click", () => {
    searchInput.value = button.dataset.specialty;
    locationInput.value = "";
    filterDoctors();
  });
});

document.querySelectorAll("[data-profile]").forEach((button) => {
  button.addEventListener("click", () => {
    const doctor = doctorProfiles[button.dataset.profile];
    if (!doctor) return;
    document.querySelector("#profile-dialog-content").innerHTML = `
      <img class="profile-dialog-image" src="${doctor.image}" alt="">
      <div class="eyebrow">${doctor.specialty}</div>
      <h2 id="profile-dialog-title">${doctor.name}</h2>
      <p class="profile-focus">${doctor.focus}</p>
      <div class="profile-detail"><strong>Location</strong><span>${doctor.location}</span></div>
      <div class="profile-detail"><strong>Credentials</strong><span>${doctor.experience}</span></div>
      <p class="profile-about">${doctor.about}</p>
      <button class="button button-primary profile-book" type="button" data-profile-book="${doctor.name}">Request appointment <span>→</span></button>`;
    profileDialog.showModal();
    profileDialog.querySelector("[data-profile-book]").addEventListener("click", (event) => {
      const selectedDoctor = event.currentTarget.dataset.profileBook;
      profileDialog.close();
      openBooking(selectedDoctor);
    }, { once: true });
  });
});

function openBooking(doctorName = "") {
  const select = document.querySelector("#booking-doctor");
  if (doctorName) select.value = doctorName;
  document.querySelector("#form-feedback").textContent = "";
  bookingDialog.showModal();
}
document.querySelectorAll("[data-book]").forEach((button) => button.addEventListener("click", () => openBooking()));
document.querySelectorAll(".dialog-close").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
[profileDialog, bookingDialog].forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
});

document.querySelector("#booking-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const feedback = document.querySelector("#form-feedback");
  feedback.textContent = "Demo only: your details have not been sent. Connect an appointment API to enable real booking.";
  feedback.classList.add("visible");
  event.currentTarget.reset();
});

const menuToggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".main-nav");
menuToggle.addEventListener("click", () => {
  const isOpen = nav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
  menuToggle.setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
});
nav.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    nav.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
  });
});
