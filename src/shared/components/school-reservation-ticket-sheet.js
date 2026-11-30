import { createAppBottomSheet } from "./app-bottom-sheet.js";
import { createElement } from "../utils/dom.js";
import { getTicketReservableCount } from "../services/school-reservation-ticket-service.js";

export function createSchoolReservationTicketSheet({ title = "이용권 선택", tickets, selectedId, getLabel, getValidityLabel, showReservableCount = true, formatReservableCount = (count) => `예약 가능 : ${count}회`, showValidity = true, validityLabel = "기간", isDisabled = () => false, confirmLabel, onSelect, onClose }) {
  let pendingId = selectedId || "";
  const list = createElement("div", { className: "school-app-ticket-sheet-list" });
  const content = createElement("div", { className: "school-app-ticket-sheet-content" });
  const confirmButton = confirmLabel && createElement("button", {
    className: "button button--primary", type: "button", textContent: confirmLabel,
    dataset: { action: "confirmReservationTicket" },
  });
  content.append(list);
  const { overlay, close } = createAppBottomSheet({
    title, content, footerButton: confirmButton, onClose,
    area: "reservationTicketSheet", closeAction: "closeTicketSheet",
  });
  const controls = new Map();
  const updateSelection = () => {
    controls.forEach(({ option, radio, ticket }) => {
      radio.checked = ticket.id === pendingId;
      radio.disabled = isDisabled(ticket);
      option.classList.toggle("is-selected", radio.checked);
      option.dataset.state = radio.disabled ? "disabled" : radio.checked ? "selected" : "idle";
    });
    if (confirmButton) {
      const selected = controls.get(pendingId);
      confirmButton.disabled = !selected || pendingId === selectedId || isDisabled(selected.ticket);
    }
  };
  if (!tickets.length) list.append(createElement("p", { className: "school-registration-ticket-empty", textContent: "사용 가능한 이용권이 없습니다." }));
  tickets.forEach((ticket) => {
    const option = createElement("label", { className: "school-registration-ticket-option school-app-ticket-sheet-option" });
    const radio = createElement("input", {
      type: "radio", value: ticket.id, ariaLabel: `${getLabel(ticket)} 선택`,
      dataset: { action: "selectReservationTicket", entityId: ticket.id },
    });
    radio.name = "ticketSheetSelection";
    radio.addEventListener("click", () => {
      if (isDisabled(ticket)) { updateSelection(); return; }
      if (confirmButton) { pendingId = ticket.id; updateSelection(); return; }
      if (ticket.id === selectedId) { close(); return; }
      pendingId = ticket.id;
      updateSelection();
      overlay.remove();
      onSelect(ticket);
    });
    const text = createElement("span", { className: "school-app-ticket-sheet-text" });
    const details = createElement("span", { className: "school-app-ticket-sheet-details" });
    if (showReservableCount) {
      details.append(createElement("span", { textContent: formatReservableCount(getTicketReservableCount(ticket)) }));
    }
    if (showValidity) {
      details.append(createElement("span", { className: "school-app-ticket-sheet-validity", textContent: `${validityLabel} : ${getValidityLabel(ticket)}` }));
    }
    text.append(createElement("strong", { textContent: getLabel(ticket) }), details);
    option.append(radio, text);
    controls.set(ticket.id, { option, radio, ticket });
    list.append(option);
  });
  updateSelection();
  if (confirmButton) {
    confirmButton.addEventListener("click", () => {
      if (confirmButton.disabled) return;
      if (onSelect(controls.get(pendingId).ticket) !== false) overlay.remove();
    });
  }
  return overlay;
}
