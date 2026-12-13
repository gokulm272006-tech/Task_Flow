const mongoose = require('mongoose');
const Board = require('../models/Board');

/**
 * Find a user's membership entry on a board (handles populated or unpopulated member.user).
 */
const findMember = (board, userId) => {
  const targetId = userId.toString();
  return board.members.find((m) => {
    const memberUserId = m.user._id ? m.user._id.toString() : m.user.toString();
    return memberUserId === targetId;
  });
};

/**
 * Checks whether a user is a member of the board (any role: owner, member, or viewer).
 * Returns { error, message } on failure, or { board, member } on success.
 */
const canView = async (boardId, userId) => {
  if (!mongoose.Types.ObjectId.isValid(boardId)) {
    return { error: 400, message: 'Invalid board ID' };
  }

  const board = await Board.findById(boardId);
  if (!board) {
    return { error: 404, message: 'Board not found' };
  }

  const member = findMember(board, userId);
  if (!member) {
    return { error: 403, message: 'Access denied: you are not a member of this board' };
  }

  return { board, member };
};

/**
 * Checks whether a user can edit a board (must be a member and NOT a viewer).
 * Returns { error, message } on failure, or { board } on success.
 */
const canEdit = async (boardId, userId) => {
  const result = await canView(boardId, userId);
  if (result.error) {
    return result;
  }

  if (result.member.role === 'viewer') {
    return { error: 403, message: 'Access denied: viewers cannot edit this board' };
  }

  return { board: result.board };
};

module.exports = { canView, canEdit };
