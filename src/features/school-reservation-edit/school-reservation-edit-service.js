import { getSchoolHomeReservations, saveSchoolHomeReservation } from "../../shared/storage/school-home-storage.js";
import { getStoredMembers, updateTicketHistoryCounters } from "../../shared/storage/member-storage.js";
import { getTicketReservableCount, isReservationTicketAvailable } from "../../shared/services/school-reservation-ticket-service.js";
import { getReservationRegistrationSnapshot } from "../school-home/school-home-reservation-service.js";

export { getTicketReservableCount } from "../../shared/services/school-reservation-ticket-service.js";

export function getReservedDatesForEdit(reservation, reservations) {
  return new Set(reservations.filter((item) => item.id !== reservation.id
    && item.memberId === reservation.memberId && item.petId === reservation.petId
    && item.status !== "취소").map((item) => item.date));
}

export function getTicketChangePreview(reservation, tickets, currentTicketId, nextTicketId) {
  const projectedCount = (ticket, selectedId) => {
    const changes = selectedId !== reservation.ticketHistoryId;
    return getTicketReservableCount(ticket)
      + (changes && ticket.id === reservation.ticketHistoryId ? 1 : 0)
      - (changes && ticket.id === selectedId ? 1 : 0);
  };
  return tickets.map((ticket) => ({
    ticketHistoryId: ticket.id,
    ticketName: ticket.ticketName,
    before: projectedCount(ticket, currentTicketId),
    after: projectedCount(ticket, nextTicketId),
  })).filter((item) => item.before !== item.after);
}

export function getReservationEditSnapshot(reservationId, {
  reservations = getSchoolHomeReservations(),
  members = getStoredMembers(),
} = {}) {
  const reservation = reservations.find((item) => item.id === reservationId);
  const member = members.find((item) => item.id === reservation?.memberId);
  return JSON.stringify({ reservationId: reservation?.id || null, data: getReservationRegistrationSnapshot(member, reservations) });
}

export function saveReservationEdit(reservationId, { date, ticketHistoryId, memo }, { expectedSnapshot } = {}) {
  if (expectedSnapshot && expectedSnapshot !== getReservationEditSnapshot(reservationId)) return { conflict: true };
  const reservations = getSchoolHomeReservations();
  const reservation = reservations.find((item) => item.id === reservationId);
  if (!reservation || reservation.status === "취소") return { reservation: null };
  if (!date) return { message: "예약 날짜를 선택해 주세요." };
  const duplicate = getReservedDatesForEdit(reservation, reservations).has(date);
  if (duplicate) return { message: "이미 예약된 날짜가 있습니다." };
  const member = getStoredMembers().find((item) => item.id === reservation.memberId);
  const pet = member?.pets?.find((item) => item.id === reservation.petId);
  const ticket = pet?.ticketHistories?.find((item) => item.id === ticketHistoryId);
  const changed = ticketHistoryId !== reservation.ticketHistoryId;
  const ticketContext = { memberId: reservation.memberId, petId: reservation.petId, ticketHistories: pet?.ticketHistories || [] };
  if (changed && !isReservationTicketAvailable(ticket, reservations, ticketContext)) return { message: "사용 가능한 이용권이 없습니다." };
  if (changed) {
    const context = { memberId: reservation.memberId, petId: reservation.petId };
    if (reservation.ticketHistoryId) updateTicketHistoryCounters({ ...context, ticketHistoryId: reservation.ticketHistoryId, reservableDelta: 1 });
    updateTicketHistoryCounters({ ...context, ticketHistoryId: ticket.id, reservableDelta: -1 });
  }
  return { reservation: saveSchoolHomeReservation({
    ...reservation,
    date,
    ...(memo !== undefined ? { memo } : {}),
    ...(changed ? { ticketHistoryId: ticket.id, ticketId: ticket.ticketId || ticket.id, ticketName: ticket.ticketName, isOverbooked: false } : {}),
  }) };
}
