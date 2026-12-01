// Logging out while sitting in a Room.

/**
 * Release the seat before the token is dropped. Without this the server only sees a disconnect and keeps the seat
 * ("disconnected") until the sweeper expires it, so the other players see a ghost seat and a Host who logged out blocks the Room.
 * `emit` is emitSocket (it returns false while the socket is not connected). Returns true when leave_room was sent.
 */
export function leaveRoomBeforeLogout(roomCode, emit) {
  if (!roomCode) return false
  return emit('leave_room', { roomCode }) === true
}
