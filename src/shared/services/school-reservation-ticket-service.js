import { getDateKey, getLatestUsedTicketHistoryId, getTicketExpiryDate, getValidDays } from "./ticket-status-service.js";

export function compareTicketsByNameAndIssue(left, right) {
  return String(left.ticketName || left.name || "").localeCompare(String(right.ticketName || right.name || ""), "ko")
    || getTicketIssuedTime(left) - getTicketIssuedTime(right);
}

function getTicketIssuedTime(ticket) {
  const issuedTime = Date.parse(ticket.issuedAt || "");
  return Number.isFinite(issuedTime) ? issuedTime : Number.MAX_SAFE_INTEGER;
}

function getReservationTicketExpiryKey(ticket, reservations, context) {
  return getDateKey(ticket.expiresAt || getTicketExpiryDate(ticket, reservations, context));
}

export function compareTicketsByExpiry(left, right, reservations, context) {
  const leftExpiry = getTicketExpiryDate(left, reservations, context)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  const rightExpiry = getTicketExpiryDate(right, reservations, context)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  if (leftExpiry !== rightExpiry) return leftExpiry - rightExpiry;
  return String(left.issuedAt || left.id).localeCompare(String(right.issuedAt || right.id));
}

export function getTicketReservableCount(ticket) {
  return Math.max(Number(ticket?.reservableCount ?? ticket?.remainingCount) || 0, 0);
}

export function getTicketValidityLabel(ticket, reservations = [], context = {}, today = new Date()) {
  if (ticket?.unlimitedValidity) return "무제한";
  const expiryKey = ticket && getReservationTicketExpiryKey(ticket, reservations, context);
  if (expiryKey) {
    const days = Math.max((Date.parse(expiryKey) - Date.parse(getDateKey(today))) / 86_400_000, 0);
    return `${days}일 남음`;
  }
  if (ticket?.validity && ticket?.unit) return `${ticket.validity}${ticket.unit}`;
  if (ticket?.validDays) return `${ticket.validDays}일`;
  return "유효기간 미정";
}

export function isReservationTicketAvailable(ticket, reservations = [], context = {}) {
  if (!ticket || getTicketReservableCount(ticket) < 1) return false;
  const expiry = ticket.expiresAt || getTicketExpiryDate(ticket, reservations, context);
  const expiryKey = getDateKey(expiry);
  return !expiryKey || expiryKey >= getDateKey(new Date());
}

export function getAvailableReservationTickets(pet, reservations = [], memberId = "") {
  const ticketHistories = pet?.ticketHistories || [];
  const context = { memberId, petId: pet?.id || "", ticketHistories };
  return ticketHistories.filter((ticket) => isReservationTicketAvailable(ticket, reservations, context));
}

export function getDefaultReservationTicket(pet, reservations = [], memberId = "", petId = pet?.id || "") {
  const tickets = getAvailableReservationTickets(pet, reservations, memberId);
  const context = { memberId, petId, ticketHistories: pet?.ticketHistories || [] };
  const latestTicketHistoryId = getLatestUsedTicketHistoryId(reservations, context);
  const latestTicket = tickets.find((ticket) => ticket.id === latestTicketHistoryId);
  if (latestTicket) return latestTicket;

  return tickets.map((ticket) => ({
    ticket,
    priority: getReservationTicketPriority(ticket, reservations, context),
  })).sort((left, right) => {
    for (let index = 0; index < left.priority.length; index += 1) {
      const difference = left.priority[index] - right.priority[index];
      if (difference) return difference;
    }
    return 0;
  })[0]?.ticket || null;
}

function getReservationTicketPriority(ticket, reservations, context) {
  const expiryKey = ticket.unlimitedValidity ? "" : getReservationTicketExpiryKey(ticket, reservations, context);
  const expiryPriority = expiryKey ? Date.parse(expiryKey) : Number.MAX_SAFE_INTEGER;
  const validDays = Number(ticket.validDays) || getValidDays(ticket);
  const validityType = ticket.unlimitedValidity ? 2 : validDays > 0 ? 0 : 1;
  return [expiryPriority, validityType, validityType === 0 ? validDays : 0, getTicketIssuedTime(ticket)];
}

export function getTicketUsageRound(reservation, ticketHistory, reservations, { includeTotal = true } = {}) {
  const totalCount = Math.max(Number(ticketHistory?.usageTotalCount ?? ticketHistory?.totalCount ?? ticketHistory?.quantity) || 0, 0);
  if (!reservation?.ticketHistoryId || reservation?.isOverbooked || (includeTotal && totalCount <= 0)) return "-";

  const ticketReservations = (reservations || [])
    .map((item) => item.id === reservation.id ? reservation : item)
    .filter((item) => item.ticketHistoryId === reservation.ticketHistoryId && item.status !== "취소")
    .sort((left, right) => {
      const visitDateOrder = String(left.date || "").localeCompare(String(right.date || ""));
      if (visitDateOrder !== 0) return visitDateOrder;
      const leftTime = Date.parse(left.createdAt || left.reservedAt || left.date || "");
      const rightTime = Date.parse(right.createdAt || right.reservedAt || right.date || "");
      if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return leftTime - rightTime;
      return String(left.id || "").localeCompare(String(right.id || ""));
    });
  const usageRound = ticketReservations.findIndex((item) => item.id === reservation.id) + 1;
  return usageRound > 0 ? includeTotal ? `${usageRound}/${totalCount}회차` : `${usageRound}회차` : "-";
}
