import { renderSchoolReservationDetail } from "../features/school-reservation-detail/school-reservation-detail-renderer.js";
import { RESERVATION_TICKET_CHANGED_MESSAGE, RESERVATION_UPDATED_MESSAGE } from "../shared/components/school-reservation-info.js";

const url = new URL(window.location.href);
const reservationId = url.searchParams.get("reservationId");
const toast = url.searchParams.get("toast");
const toastMessage = toast === "reservationTicketChanged" ? RESERVATION_TICKET_CHANGED_MESSAGE
  : toast === "reservationUpdated" ? RESERVATION_UPDATED_MESSAGE : "";
if (toastMessage) {
  url.searchParams.delete("toast");
  window.history.replaceState(window.history.state, "", url);
}
renderSchoolReservationDetail(document.querySelector("#app"), reservationId, toastMessage);
window.matchMedia("(max-width: 430px)").addEventListener("change", () => {
  renderSchoolReservationDetail(document.querySelector("#app"), reservationId);
});
