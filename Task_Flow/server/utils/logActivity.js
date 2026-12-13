const Activity = require('../models/Activity');

/**
 * Records an activity entry for a board action.
 * Errors are logged rather than thrown so activity logging never breaks the main request.
 */
const logActivity = async (boardId, userId, action) => {
  try {
    await Activity.create({
      board: boardId,
      user: userId,
      action,
    });
  } catch (error) {
    console.error('Activity log error:', error.message);
  }
};

module.exports = logActivity;
