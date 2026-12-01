import { getAvailableReservationTickets, getDefaultReservationTicket, getTicketReservableCount } from "../../shared/services/school-reservation-ticket-service.js";

export function getReservationPet(member, petId) {
  return (member?.pets || []).find((pet) => pet.id === petId) || null;
}

export function getPetReservationCount(reservations, memberId, petId) {
  return (reservations || []).filter((reservation) => {
    return reservation.memberId === memberId && reservation.petId === petId;
  }).length;
}

export function getPetReservationLimit(pet) {
  return Number(pet?.totalReservableCountByType?.school) || 0;
}

export function getPetReservableCount(pet, reservations = [], memberId = "") {
  return getAvailableReservationTickets(pet, reservations, memberId)
    .reduce((total, ticket) => total + getTicketReservableCount(ticket), 0);
}

export function getReservationRegistrationSnapshot(member, reservations = []) {
  const byId = (left, right) => String(left.id).localeCompare(String(right.id));
  const snapshot = {
    memberId: member?.id || "",
    pets: (member?.pets || []).map((pet) => ({
      id: pet.id,
      tickets: [...(pet.ticketHistories || [])].sort(byId),
      availableTicketIds: getAvailableReservationTickets(pet, reservations, member.id)
        .map((ticket) => ticket.id).sort(),
    })).sort(byId),
    reservations: reservations.filter((reservation) => reservation.memberId === member?.id).sort(byId),
  };
  return JSON.stringify(snapshot, (key, value) => {
    if (key === "ownerTags" || key === "petTags") return undefined;
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)));
  });
}

export function hasReservationRegistrationChanged(previousSnapshot, currentSnapshot, { petId, ticketId }) {
  const getSelectedSnapshot = (snapshot) => {
    const { pets, ...registration } = JSON.parse(snapshot);
    const pet = pets.find((item) => item.id === petId);
    return {
      ...registration,
      petId: pet?.id,
      ticket: ticketId ? pet?.tickets.find((item) => item.id === ticketId) : undefined,
      isTicketAvailable: Boolean(ticketId && pet?.availableTicketIds.includes(ticketId)),
    };
  };
  return JSON.stringify(getSelectedSnapshot(previousSnapshot)) !== JSON.stringify(getSelectedSnapshot(currentSnapshot));
}

export function reconcileReservationRegistrationSelection(draft, member, reservations, { capacityClosedDates = [] } = {}) {
  const pet = getReservationPet(member, draft.petId);
  const tickets = getAvailableReservationTickets(pet, reservations, draft.memberId);
  const selectedTicket = tickets.find((ticket) => ticket.id === draft.ticketId)
    || getDefaultReservationTicket(pet, reservations, draft.memberId, draft.petId);
  const existingByDate = getRegistrationReservationsByDate(draft, reservations);
  const closedDates = new Set(capacityClosedDates);
  const dates = draft.selectedDates.filter((date) => {
    const existing = existingByDate.get(date);
    return existing ? existing.isOverbooked && selectedTicket : !closedDates.has(date);
  }).sort();
  const selectedDates = selectedTicket && tickets.length > 1
    ? dates.slice(0, getTicketReservableCount(selectedTicket))
    : dates;
  const plan = getReservationRegistrationPlan(selectedDates, existingByDate, selectedTicket);
  return {
    ticketId: selectedTicket?.id || "",
    selectedDates: plan.dates,
  };
}

export function getRegistrationReservationsByDate({ memberId, petId }, reservations = []) {
  return new Map(reservations
    .filter((reservation) => reservation.memberId === memberId && reservation.petId === petId && reservation.status !== "취소")
    .map((reservation) => [reservation.date, reservation]));
}

export function getReservationRegistrationPlan(selectedDates, existingByDate, selectedTicket) {
  const dates = [];
  const ticketDates = new Set();
  let newOverbookedCount = 0;
  let linkedOverbookedCount = 0;
  const capacity = selectedTicket ? getTicketReservableCount(selectedTicket) : 0;
  for (const date of [...new Set(selectedDates)].sort()) {
    const existing = existingByDate.get(date);
    if (existing && (!existing.isOverbooked || ticketDates.size >= capacity)) continue;
    dates.push(date);
    if (ticketDates.size < capacity) {
      ticketDates.add(date);
      if (existing) linkedOverbookedCount += 1;
    } else {
      newOverbookedCount += 1;
    }
  }
  return { dates, ticketDates, newOverbookedCount, linkedOverbookedCount };
}

export function shouldRequireTicketChange({ selectedDateCount = 0, selectedTicket, availableTickets = [] } = {}) {
  const ticketCapacity = Number(selectedTicket?.reservableCount ?? selectedTicket?.remainingCount) || 0;
  return availableTickets.length > 1 && selectedDateCount >= ticketCapacity;
}

export function getRegistrationValidation({
  member, pet, ticketSelected = true, selectedDates, reservations, capacityClosedDates = [],
  allowOverLimit = false, allowOverbookedLinks = false,
}) {
  const dates = selectedDates || [];
  if (!member || !pet) return { isValid: false, message: "회원을 선택해 주세요." };
  if (!ticketSelected) return { isValid: false, message: "이용권을 선택해 주세요." };
  if (!dates.length) return { isValid: false, message: "예약 날짜를 선택해 주세요." };

  const existingByDate = getRegistrationReservationsByDate({ memberId: member.id, petId: pet.id }, reservations);
  const canLink = (date) => allowOverbookedLinks && existingByDate.get(date)?.isOverbooked;
  if (dates.some((date) => existingByDate.has(date) && !canLink(date))) {
    return { isValid: false, message: "이미 예약된 날짜가 있습니다." };
  }
  if (dates.some((date) => capacityClosedDates.includes(date) && !canLink(date))) {
    return { isValid: false, message: "마감된 날짜가 있습니다." };
  }

  const total = getPetReservableCount(pet, reservations, member.id);
  if (dates.length > total && !allowOverLimit) return { isValid: false, message: "예약 가능한 횟수를 초과했습니다." };
  return { isValid: true, message: "" };
}

export function createSchoolReservation({ member, pet, date, ticket, memo, isOverbooked = false }) {
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return {
    id: `school-reservation-${id}-${date}`,
    date,
    memberId: member.id,
    petId: pet.id,
    petName: pet.petName || pet.dogName || "",
    breed: pet.breed || "",
    guardianName: member.guardianName || "",
    phoneNumber: member.phoneNumber || "",
    address: member.address || "",
    addressDetail: member.addressDetail || "",
    ownerTags: member.ownerTags || [],
    petTags: pet.petTags || [],
    birthDate: pet.birthDate || "",
    animalRegistrationNumber: pet.animalRegistrationNumber || "",
    coatColor: pet.coatColor || "",
    weight: pet.weight || "",
    gender: pet.gender || "",
    neuteredStatus: pet.neuteredStatus || "",
    memo: memo ?? pet.memo ?? "",
    totalReservableCount: getPetReservationLimit(pet),
    isOverbooked: Boolean(isOverbooked || !ticket?.id),
    ticketHistoryId: ticket?.id || "",
    ticketId: ticket?.ticketId || ticket?.id || "",
    ticketName: ticket?.ticketName || "",
  };
}

export function createPickdropReservation({ member, pet, daycareReservationId, date, type }) {
  return {
    id: `pickdrop-reservation-${Date.now()}-${type}-${date}`,
    daycareReservationId,
    date,
    type,
    memberId: member.id,
    petId: pet.id,
    petName: pet.petName || pet.dogName || "",
    breed: pet.breed || "",
    guardianName: member.guardianName || "",
  };
}
