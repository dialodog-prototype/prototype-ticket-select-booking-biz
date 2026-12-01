import { createAppBottomSheet } from "../../shared/components/app-bottom-sheet.js";
import { prepareModalOverlay } from "../../shared/components/modal.js";
import { getCalendarMatrix, getMonthLabel, shiftMonth } from "../school-home/school-home-state.js";
import { createElement } from "../../shared/utils/dom.js";

export function createReservationDatePicker({ selectedDate, originalDate, closedDates = new Set(), getDisabledDates, onSelect, onClose, presentation = "modal", trigger, canDismiss = () => true }) {
  const template = document.querySelector('[data-template="reservationDatePicker"]').content.firstElementChild.cloneNode(true);
  const isPopover = presentation === "popover";
  const isBottomSheet = !isPopover && window.matchMedia("(max-width: 430px)").matches;
  const confirmButton = originalDate && createElement("button", {
    className: "button button--primary", type: "button", textContent: "변경",
    dataset: { action: "confirmReservationDate" },
  });
  let bottomSheet;
  if (isBottomSheet) {
    const content = template.querySelector('[data-area="datePickerContent"]');
    const header = content.querySelector('[data-area="datePickerHeader"]');
    const title = header.textContent.trim();
    const closeText = template.querySelector('[data-action="closeDatePicker"]').textContent.trim();
    header.remove();
    content.className = "reservation-datepicker__body";
    bottomSheet = createAppBottomSheet({
      title, content, footerButton: confirmButton, onClose,
      area: "reservationDatePicker", className: "reservation-datepicker--sheet",
      ariaLabel: template.querySelector('[role="dialog"]').getAttribute("aria-label"),
      closeAction: "closeDatePicker", closeText,
    });
  } else if (confirmButton) {
    template.querySelector('[data-area="datePickerActions"]').append(confirmButton);
  }
  const overlay = bottomSheet?.overlay || template;
  let month = selectedDate.slice(0, 7);
  const close = bottomSheet?.close || (() => {
    document.removeEventListener("pointerdown", handleOutside);
    document.removeEventListener("keydown", handleKeydown);
    overlay.remove();
    onClose();
  });
  const handleOutside = (event) => {
    if (canDismiss() && !overlay.contains(event.target) && !trigger?.contains(event.target)) close();
  };
  const handleKeydown = (event) => {
    if (event.key !== "Escape" || !canDismiss()) return;
    event.preventDefault();
    close();
  };
  if (isPopover) {
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKeydown);
  } else if (!bottomSheet) {
    prepareModalOverlay(overlay, { onEscape: close });
    overlay.querySelector('[data-action="closeDatePicker"]')?.addEventListener("click", close);
  }
  const renderDates = (currentDate = selectedDate) => {
    if (currentDate !== selectedDate) {
      selectedDate = currentDate;
      month = currentDate.slice(0, 7);
    }
    overlay.querySelector('[data-field="calendarMonth"]').textContent = getMonthLabel(month);
    const dates = overlay.querySelector('[data-area="calendarDates"]');
    dates.replaceChildren();
    const disabledDates = getDisabledDates();
    if (confirmButton) {
      confirmButton.disabled = selectedDate === originalDate || disabledDates.has(selectedDate) || closedDates.has(selectedDate);
    }
    getCalendarMatrix(month).forEach((week) => {
      if ((isPopover || confirmButton) && !week.some((cell) => cell.isCurrentMonth)) return;
      const row = createElement("div", { className: "reservation-datepicker__week" });
      week.forEach((cell) => {
        if (confirmButton && !cell.isCurrentMonth) {
          row.append(createElement("span"));
          return;
        }
        const isClosed = closedDates.has(cell.dateKey);
        const note = confirmButton && cell.isCurrentMonth ? (isClosed ? "마감" : cell.isHoliday ? "휴무" : "") : "";
        const button = createElement("button", {
          className: "reservation-datepicker__date",
          type: "button",
          textContent: String(cell.dayNumber),
          ariaLabel: `${cell.dateKey}${disabledDates.has(cell.dateKey) ? " 이미 예약됨" : ""}${note ? ` ${note}` : ""}`,
          dataset: { action: "selectReservationDate", date: cell.dateKey, state: cell.dateKey === selectedDate ? "selected" : cell.isCurrentMonth ? "normal" : "muted" },
        });
        button.disabled = disabledDates.has(cell.dateKey) || (isPopover && !cell.isCurrentMonth)
          || isClosed;
        if (isPopover && !cell.isCurrentMonth) button.dataset.state = "muted";
        if (note) {
          button.append(createElement("small", { className: "reservation-datepicker__day-note", textContent: note }));
        }
        button.setAttribute("aria-pressed", String(cell.dateKey === selectedDate));
        button.addEventListener("click", () => {
          if (!isPopover && getDisabledDates().has(cell.dateKey)) {
            renderDates();
            return;
          }
          if (confirmButton) { renderDates(cell.dateKey); return; }
          if (onSelect(cell.dateKey, renderDates) === false) return;
          close();
        });
        row.append(button);
      });
      dates.append(row);
    });
  };
  for (const [action, offset] of [["previousMonth", -1], ["nextMonth", 1]]) {
    overlay.querySelector(`[data-action="${action}"]`).addEventListener("click", () => { month = shiftMonth(month, offset); renderDates(); });
  }
  confirmButton?.addEventListener("click", () => {
    if (!confirmButton.disabled && onSelect(selectedDate, renderDates) !== false) close();
  });
  renderDates();
  return overlay;
}
