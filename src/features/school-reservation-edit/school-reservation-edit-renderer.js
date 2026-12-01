import { getSchoolHomeCapacityClosedDates, getSchoolHomeReservations } from "../../shared/storage/school-home-storage.js";
import { getStoredMembers } from "../../shared/storage/member-storage.js";
import { createReservationInfo, formatReservationDate, getReservationTicketDisplayName, EMPTY_RESERVATION_TICKET_LABEL } from "../../shared/components/school-reservation-info.js";
import { createSchoolReservationTicketSheet } from "../../shared/components/school-reservation-ticket-sheet.js";
import { createSchoolReservationCancelAlert } from "../../shared/components/school-reservation-cancel-alert.js";
import { createAlertDialog, createConfirmAlert } from "../../shared/components/alert.js";
import { cancelSchoolReservation } from "../../shared/services/school-reservation-cancellation-service.js";
import { compareTicketsByNameAndIssue, getTicketUsageRound } from "../../shared/services/school-reservation-ticket-service.js";
import { getReservationTicketOptions, NO_RESERVATION_TICKET_CHANGE_MESSAGE } from "../school-reservation-detail/school-reservation-detail-service.js";
import { createElement } from "../../shared/utils/dom.js";
import { getReservedDatesForEdit, getTicketChangePreview, getReservationEditSnapshot, saveReservationEdit } from "./school-reservation-edit-service.js";
import { createReservationDatePicker } from "./school-reservation-edit-datepicker.js";
import { createToast, TOAST_AUTO_DISMISS_MS } from "../../shared/components/toast.js";

export function renderSchoolReservationEdit(page, reservationId, {
  pendingDraft, reservations = getSchoolHomeReservations(), members = getStoredMembers(),
} = {}) {
  const reservation = reservations.find((item) => item.id === reservationId);
  if (!reservation || reservation.status === "취소") { window.location.replace("./index.html"); return; }
  const member = members.find((item) => item.id === reservation.memberId);
  const pet = member?.pets?.find((item) => item.id === reservation.petId);
  const draft = { ...reservation, ...pendingDraft };
  const expectedSnapshot = getReservationEditSnapshot(reservationId, { reservations, members });
  const disabledDates = getReservedDatesForEdit(reservation, reservations);
  const closedDates = new Set(getSchoolHomeCapacityClosedDates());
  const ticketOptions = getReservationTicketOptions(reservation, { reservations, member: member || null });
  const availableTickets = [...ticketOptions.availableTickets].sort(compareTicketsByNameAndIssue);
  const saveButton = page.querySelector('[data-action="saveReservationEdit"]');
  const memo = page.querySelector('[data-field="reservationMemo"]');
  memo.value = draft.memo || "";
  const hasChanges = () => draft.date !== reservation.date
    || (draft.ticketHistoryId || "") !== (reservation.ticketHistoryId || "")
    || (draft.memo || "") !== (reservation.memo || "");
  const updateSaveButton = () => {
    const memoExceedsLimit = draft.memo !== reservation.memo && memo.value.length > memo.maxLength;
    memo.setAttribute("aria-invalid", String(memoExceedsLimit));
    saveButton.disabled = memoExceedsLimit || !hasChanges();
  };
  updateSaveButton();
  const detailUrl = `./school-reservation-detail.html?reservationId=${encodeURIComponent(reservation.id)}`;
  const cancelSuccess = () => { window.location.href = "./index.html?toast=reservationCancelled"; };
  const showFailure = (message, { title = "예약 수정 실패", onConfirm } = {}) => {
    const alert = createConfirmAlert({
      title, message, area: "reservationEditFailureAlert", modal: "reservationEditFailureAlert",
      onConfirm: () => {
        try {
          onConfirm?.();
        } catch (error) {
          if (!error.isPrototypeOperationError) throw error;
          return;
        }
        alert.remove();
      },
    });
    document.body.append(alert);
  };
  page.querySelector('[data-action="closeReservationEdit"]').addEventListener("click", () => { window.location.href = detailUrl; });
  page.querySelector('[data-action="cancelReservation"]').addEventListener("click", () => {
    document.body.append(createSchoolReservationCancelAlert({
      message: "예약을 취소하시겠습니까?\n취소 후에는 변경이 불가능합니다.",
      onConfirm: () => {
        try {
          const current = getSchoolHomeReservations().find((item) => item.id === reservationId);
          if (current?.status === "취소" || cancelSchoolReservation(current).reservation) {
            cancelSuccess();
            return;
          }
        } catch (error) {
          if (!error.isPrototypeOperationError) throw error;
        }
        showFailure("예약을 취소하지 못했습니다. 다시 시도해 주세요.", {
          title: "예약 취소 실패",
          onConfirm: () => {
            const current = getSchoolHomeReservations().find((item) => item.id === reservationId);
            if (current?.status === "취소") cancelSuccess();
          },
        });
      },
    }));
  });
  page.querySelector('[data-area="reservationInfo"]').append(createReservationInfo(reservation, member, pet));
  memo.addEventListener("input", () => { draft.memo = memo.value; updateSaveButton(); });
  const dateLabel = page.querySelector('[data-field="reservationDateLabel"]');
  dateLabel.textContent = formatReservationDate(draft.date);
  const dateButton = page.querySelector('[data-action="editReservationDate"]');
  dateButton.addEventListener("click", () => {
    const picker = createReservationDatePicker({
      selectedDate: draft.date,
      originalDate: reservation.date,
      closedDates,
      getDisabledDates: () => disabledDates,
      onSelect: (date) => {
        draft.date = date;
        dateLabel.textContent = formatReservationDate(date);
        updateTicket();
      },
      onClose: () => dateButton.focus(),
    });
    page.append(picker);
    picker.querySelector('[data-action="previousMonth"]').focus();
  });
  const refreshAfterConflict = () => {
    const latestReservations = getSchoolHomeReservations();
    const current = latestReservations.find((item) => item.id === reservationId);
    if (!current || current.status === "취소") {
      showFailure("이미 취소된 예약입니다.", { onConfirm: () => window.location.replace("./index.html") });
      return;
    }
    const latestMembers = getStoredMembers();
    const refreshedPage = page.cloneNode(true);
    refreshedPage.querySelector('[data-area="reservationInfo"]').replaceChildren();
    refreshedPage.querySelectorAll('[data-area="reservationDatePicker"], [data-area="reservationTicketSheet"], [data-role="toast"]').forEach((item) => item.remove());
    page.replaceWith(refreshedPage);
    renderSchoolReservationEdit(refreshedPage, reservationId, {
      reservations: latestReservations,
      members: latestMembers,
      pendingDraft: draft.memo !== reservation.memo ? { memo: draft.memo } : undefined,
    });
  };
  saveButton.addEventListener("click", () => {
    if (saveButton.disabled) return;
    let result;
    try {
      result = saveReservationEdit(reservation.id, draft, { expectedSnapshot });
    } catch (error) {
      if (!error.isPrototypeOperationError) throw error;
      showFailure("알 수 없는 오류가 발생했습니다. 다시 시도해 주세요.");
      return;
    }
    if (result.conflict) {
      showFailure("예약 또는 이용권에 변동이 있습니다.\n다시 시도해 주세요.", { onConfirm: refreshAfterConflict });
      return;
    }
    if (result.message) {
      showFailure(result.message, { onConfirm: refreshAfterConflict });
      return;
    }
    if (!result.reservation) {
      showFailure("이미 취소된 예약입니다.", { onConfirm: () => window.location.replace("./index.html") });
      return;
    }
    const ticketChanged = (result.reservation.ticketHistoryId || "") !== (reservation.ticketHistoryId || "");
    window.location.href = `${detailUrl}&toast=${ticketChanged ? "reservationTicketChanged" : "reservationUpdated"}`;
  });
  const ticketLabel = page.querySelector('[data-field="reservationTicketName"]');
  const ticketRound = page.querySelector('[data-field="reservationTicketRound"]');
  const updateTicket = () => {
    const ticket = ticketOptions.tickets.find((item) => item.id === draft.ticketHistoryId);
    const ticketName = getReservationTicketDisplayName(draft, ticket, "");
    ticketLabel.textContent = ticketName || EMPTY_RESERVATION_TICKET_LABEL;
    ticketRound.hidden = !ticketName;
    ticketRound.textContent = ticketName
      ? getTicketUsageRound(draft, ticket, reservations).replace(/^(\d+)\/(\d+)회차$/, "$1회차 / $2회차")
      : "";
    updateSaveButton();
  };
  updateTicket();
  const openTicketSheet = (event) => {
    const trigger = event.currentTarget;
    if (!availableTickets.length) {
      page.querySelector('[data-role="toast"]')?.remove();
      const toast = createToast(NO_RESERVATION_TICKET_CHANGE_MESSAGE);
      page.append(toast);
      window.setTimeout(() => toast.remove(), TOAST_AUTO_DISMISS_MS);
      return;
    }
    const sheet = createSchoolReservationTicketSheet({
      title: "이용권 변경",
      tickets: availableTickets,
      getLabel: (ticket) => ticket.ticketName || "이용권",
      getValidityLabel: ticketOptions.getValidityLabel,
      confirmLabel: "변경",
      onClose: () => trigger.focus(),
      onSelect: (ticket) => {
        const changes = getTicketChangePreview(reservation, ticketOptions.tickets, reservation.ticketHistoryId, ticket.id);
        const change = changes.find((item) => item.ticketHistoryId === ticket.id);
        const content = createElement("div", { className: "ticket-change-summary" });
        const count = createElement("p", { className: "ticket-change-summary__count" });
        count.append(
          createElement("strong", {
            className: "ticket-change-summary__before",
            textContent: `${change.before}회`,
          }),
          " → ",
          createElement("strong", {
            className: "ticket-change-summary__after",
            textContent: `${change.after}회`,
          }),
        );
        content.append(
          createElement("p", { className: "alert-dialog-message", textContent: `${ticket.ticketName}의\n이용권 횟수가 변경됩니다.` }),
          count,
        );
        const alert = createAlertDialog({
          title: "이용권 횟수 변경",
          contentNode: content,
          actions: [
            { label: "닫기", variant: "secondary", action: "cancelTicketChange", onClick: () => alert.remove() },
            { label: "변경", action: "confirmTicketChange", onClick: () => {
              Object.assign(draft, { ticketHistoryId: ticket.id, ticketId: ticket.ticketId || ticket.id, ticketName: ticket.ticketName, isOverbooked: false });
              updateTicket();
              alert.remove();
              sheet.remove();
              trigger.focus();
            } },
          ],
        });
        document.body.append(alert);
        return false;
      },
    });
    page.append(sheet);
    sheet.querySelector('[data-action="closeTicketSheet"]').focus();
  };
  page.querySelector('[data-action="editReservationTicket"]').addEventListener("click", openTicketSheet);
}
