const searchInput = document.querySelector("#doctor-search");
const locationInput = document.querySelector("#location-search");
const doctorCards = [...document.querySelectorAll(".doctor-card")];
const emptyState = document.querySelector("#empty-state");

function filterDoctors(query = searchInput.value, location = locationInput.value) {
  const term = query.trim().toLowerCase();
  const place = location.trim().toLowerCase();
  let visible = 0;
  doctorCards.forEach((card) => {
    const matchesTerm = !term || [card.dataset.name, card.dataset.specialty].some((value) => value.toLowerCase().includes(term));
    const matchesPlace = !place || card.dataset.location.toLowerCase().includes(place);
    const show = matchesTerm && matchesPlace;
    card.hidden = !show;
    if (show) visible += 1;
  });
  emptyState.hidden = visible !== 0;
  document.querySelector("#doctors").scrollIntoView({ behavior: "smooth", block: "start" });
}

document.querySelector("#search-button").addEventListener("click", () => filterDoctors());
searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") filterDoctors();
});
locationInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") filterDoctors();
});
document.querySelectorAll("[data-query]").forEach((button) => {
  button.addEventListener("click", () => {
    searchInput.value = button.dataset.query;
    filterDoctors(button.dataset.query, "");
  });
});
document.querySelectorAll("[data-specialty]").forEach((button) => {
  button.addEventListener("click", () => {
    searchInput.value = button.dataset.specialty;
    filterDoctors(button.dataset.specialty, "");
  });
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
