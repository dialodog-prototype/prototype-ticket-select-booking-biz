import { getSchoolHomeReservations, replaceSchoolHomeReservations } from "../storage/school-home-storage.js";
import {
  getStoredMembers,
  isSchoolTicketAttendanceProcessed,
  MEMBER_LIST_STORAGE_KEY,
  removeTicketHistory,
  SCHOOL_TICKET_ATTENDANCE_STORAGE_KEY,
} from "../storage/member-storage.js";
import { readJsonStorage, writeJsonStorage } from "../storage/storage-utils.js";
import { getTicketStatus } from "./ticket-status-service.js";
import { compareTicketsByExpiry } from "./school-reservation-ticket-service.js";

export function cancelTicketIssue({ memberId, petId, ticketHistoryId, today } = {}) {
  return cancelTicketIssues({ memberId, petId, ticketHistoryIds: [ticketHistoryId], today });
}

export function cancelTicketIssues({ memberId, petId, ticketHistoryIds = [], today = new Date() } = {}) {
  const ids = [...new Set(ticketHistoryIds)].filter(Boolean);
  if (!memberId || !petId || !ids.length) return { ok: false };
  const pendingKey = `schoolTicketIssueCancellation:${encodeURIComponent(memberId)}:${encodeURIComponent(petId)}`;
  const findPet = (members) => members.find((member) => member.id === memberId)?.pets?.find((item) => item.id === petId);
  let reservations = getSchoolHomeReservations();
  const pending = readJsonStorage(pendingKey, null);
  if (pending) {
    const savedMembers = readJsonStorage(MEMBER_LIST_STORAGE_KEY, []);
    const archived = findPet(savedMembers)?.cancelledTicketHistories || [];
    if (!pending.ticketHistoryIds.every((id) => archived.some((ticket) => ticket.id === id))) {
      restoreCancellationWrites(pending, reservations);
      reservations = getSchoolHomeReservations();
    }
    clearPendingCancellation(pendingKey);
  }
  const members = getStoredMembers();
  const pet = findPet(members);
  const ticketHistories = pet?.ticketHistories || [];
  const archivedIds = new Set((pet?.cancelledTicketHistories || []).map((ticket) => ticket.id));
  const activeIds = ids.filter((id) => !archivedIds.has(id));
  const targets = new Map(ticketHistories.filter((ticket) => activeIds.includes(ticket.id)).map((ticket) => [ticket.id, ticket]));
  const context = { memberId, petId, ticketHistories };
  const eligible = [...targets.values()].every((ticket) => isCancellableTicket(ticket, reservations, context));
  if (targets.size !== activeIds.length || !eligible) return { ok: false };
  if (!targets.size) return { ok: true, members, reservations, reassignedReservationIds: [], unassignedReservationIds: [] };

  const { updates, attendanceByTicket, attendedReservationIds, reassignedReservationIds, unassignedReservationIds } =
    reassignDisconnectedReservations({ ...context, reservations, targets, today });
  const processedIds = readJsonStorage(SCHOOL_TICKET_ATTENDANCE_STORAGE_KEY, []);
  const addedAttendanceIds = attendedReservationIds.filter((id) => !processedIds.includes(id));
  const changes = {
    ticketHistoryIds: activeIds,
    addedAttendanceIds,
    links: reservations.filter((reservation) => updates.has(reservation.id)).map((reservation) => ({
      id: reservation.id,
      before: getTicketLink(reservation),
      after: getTicketLink(updates.get(reservation.id)),
    })),
  };
  if (updates.size) writeJsonStorage(pendingKey, changes);
  let result;
  try {
    if (updates.size) replaceSchoolHomeReservations([...updates.values()]);
    if (addedAttendanceIds.length) {
      writeJsonStorage(SCHOOL_TICKET_ATTENDANCE_STORAGE_KEY, [...processedIds, ...addedAttendanceIds]);
    }
    result = removeTicketHistory({ memberId, petId, ticketHistoryIds: activeIds, attendanceByTicket, currentMembers: members });
    if (!result.didUpdate && updates.size) restoreCancellationWrites(changes, getSchoolHomeReservations());
  } catch (error) {
    if (updates.size) {
      try {
        restoreCancellationWrites(changes, getSchoolHomeReservations());
        clearPendingCancellation(pendingKey);
      } catch (restoreError) {
        if (!restoreError.isPrototypeOperationError) throw restoreError;
      }
    }
    throw error;
  }
  if (updates.size) clearPendingCancellation(pendingKey);
  if (!result.didUpdate) return { ok: false };
  return {
    ok: true,
    members: result.members,
    reservations: reservations.map((reservation) => updates.get(reservation.id) || reservation),
    reassignedReservationIds,
    unassignedReservationIds,
  };
}

function getTicketLink(reservation) {
  return {
    ticketHistoryId: reservation.ticketHistoryId,
    ticketId: reservation.ticketId,
    ticketName: reservation.ticketName,
    isOverbooked: reservation.isOverbooked,
    remainingCountAlreadyDeducted: reservation.remainingCountAlreadyDeducted,
  };
}

function restoreCancellationWrites({ links, addedAttendanceIds }, reservations) {
  const byId = new Map(links.map((link) => [link.id, link]));
  const restored = reservations.flatMap((reservation) => {
    const link = byId.get(reservation.id);
    if (!link || reservation.ticketHistoryId !== link.after.ticketHistoryId
      || reservation.isOverbooked !== link.after.isOverbooked) return [];
    return [{ ...reservation, ...getTicketLink(link.before) }];
  });
  if (restored.length) replaceSchoolHomeReservations(restored);
  if (addedAttendanceIds.length) {
    const ids = readJsonStorage(SCHOOL_TICKET_ATTENDANCE_STORAGE_KEY, []);
    const nextIds = ids.filter((id) => !addedAttendanceIds.includes(id));
    if (nextIds.length !== ids.length) writeJsonStorage(SCHOOL_TICKET_ATTENDANCE_STORAGE_KEY, nextIds);
  }
}

function clearPendingCancellation(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // A retry can identify committed cancellations from the archived ticket IDs.
  }
}

function reassignDisconnectedReservations({ memberId, petId, ticketHistories, reservations, targets, today }) {
  const todayKey = getDateKey(today);
  const candidates = reservations
    .filter((reservation) => {
      return reservation.memberId === memberId
        && reservation.petId === petId
        && targets.has(reservation.ticketHistoryId)
        && reservation.status !== "취소";
    })
    .sort(compareReservations);
  const availableTickets = ticketHistories
    .filter((ticket) => !targets.has(ticket.id) && getTicketReservableCount(ticket) > 0
      && isCancellableTicket(ticket, reservations, { memberId, petId, ticketHistories }))
    .sort((left, right) => compareTicketsByExpiry(left, right, reservations, { memberId, petId, ticketHistories }));
  const remainingByTicketId = new Map(availableTickets.map((ticket) => [
    ticket.id,
    getTicketReservableCount(ticket),
  ]));
  const reassignedReservationIds = [];
  const unassignedReservationIds = [];
  const updates = new Map();
  const attendanceByTicket = new Map();
  const attendedReservationIds = [];

  candidates.forEach((reservation) => {
    const cancelledTicket = targets.get(reservation.ticketHistoryId);
    const ticket = availableTickets.find((item) => (remainingByTicketId.get(item.id) || 0) > 0 && isCompatibleTicket(item, cancelledTicket));
    if (!ticket) {
      updates.set(reservation.id, {
        ...reservation, isOverbooked: true, ticketHistoryId: "", ticketId: "", ticketName: "", remainingCountAlreadyDeducted: false,
      });
      unassignedReservationIds.push(reservation.id);
      return;
    }

    updates.set(reservation.id, {
      ...reservation, isOverbooked: false, ticketHistoryId: ticket.id, ticketId: ticket.ticketId || ticket.id,
      ticketName: ticket.ticketName || reservation.ticketName || "", remainingCountAlreadyDeducted: false,
    });
    remainingByTicketId.set(ticket.id, (remainingByTicketId.get(ticket.id) || 0) - 1);
    if (isPastAttendance(reservation, todayKey)) {
      attendanceByTicket.set(ticket.id, (attendanceByTicket.get(ticket.id) || 0) + 1);
      attendedReservationIds.push(reservation.id);
    }
    reassignedReservationIds.push(reservation.id);
  });

  return { updates, attendanceByTicket, attendedReservationIds, reassignedReservationIds, unassignedReservationIds };
}

function isCompatibleTicket(ticket, cancelledTicket) {
  if (!cancelledTicket?.type) return true;
  return ticket?.type === cancelledTicket.type;
}

function isCancellableTicket(ticket, reservations, context) {
  const status = getTicketStatus(ticket, reservations, context);
  return status === "사용 전" || status === "사용 중";
}

function compareReservations(left, right) {
  const dateOrder = String(left.date || "").localeCompare(String(right.date || ""));
  if (dateOrder !== 0) return dateOrder;
  return String(left.createdAt || left.reservedAt || left.id).localeCompare(String(right.createdAt || right.reservedAt || right.id));
}

function getTicketReservableCount(ticket) {
  return Math.max(Number(ticket?.reservableCount ?? ticket?.remainingCount) || 0, 0);
}

function isPastAttendance(reservation, todayKey) {
  return isSchoolTicketAttendanceProcessed(reservation.id)
    || Boolean(reservation.attendedAt)
    || reservation.status === "이용 완료"
    || Boolean(reservation.date && reservation.date < todayKey);
}

function getDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
