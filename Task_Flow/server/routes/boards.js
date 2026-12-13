const express = require('express');
const mongoose = require('mongoose');
const Board = require('../models/Board');
const List = require('../models/List');
const Card = require('../models/Card');
const Activity = require('../models/Activity');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { canView } = require('../middleware/boardAccess');
const logActivity = require('../utils/logActivity');

const router = express.Router();

// All board routes require authentication
router.use(protect);

// POST /api/boards - Create a new board with the creator as owner
router.post('/', async (req, res, next) => {
  try {
    const { title } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ message: 'Board title is required' });
    }

    const board = await Board.create({
      title: title.trim(),
      owner: req.user._id,
      members: [{ user: req.user._id, role: 'owner' }],
    });

    await board.populate([
      { path: 'owner', select: 'name email' },
      { path: 'members.user', select: 'name email' },
    ]);

    return res.status(201).json(board);
  } catch (error) {
    next(error);
  }
});

// GET /api/boards - Get all boards where the current user is a member
router.get('/', async (req, res, next) => {
  try {
    const boards = await Board.find({ 'members.user': req.user._id })
      .populate('owner', 'name email')
      .populate('members.user', 'name email')
      .sort({ createdAt: -1 });

    return res.status(200).json(boards);
  } catch (error) {
    next(error);
  }
});

// GET /api/boards/:id - Get a single board (members only)
router.get('/:id', async (req, res, next) => {
  try {
    const access = await canView(req.params.id, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    await access.board.populate([
      { path: 'owner', select: 'name email' },
      { path: 'members.user', select: 'name email' },
    ]);

    return res.status(200).json(access.board);
  } catch (error) {
    next(error);
  }
});

// DELETE /api/boards/:id - Delete a board and its lists/cards/activity (owner only)
router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid board ID' });
    }

    const board = await Board.findById(req.params.id);
    if (!board) {
      return res.status(404).json({ message: 'Board not found' });
    }

    if (board.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Access denied: only the board owner can delete this board' });
    }

    await Promise.all([
      Card.deleteMany({ board: board._id }),
      List.deleteMany({ board: board._id }),
      Activity.deleteMany({ board: board._id }),
    ]);
    await board.deleteOne();

    return res.status(200).json({ message: 'Board deleted successfully' });
  } catch (error) {
    next(error);
  }
});

// GET /api/boards/:id/activity - Get recent activity logs for a board (members only)
router.get('/:id/activity', async (req, res, next) => {
  try {
    const access = await canView(req.params.id, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    const activities = await Activity.find({ board: req.params.id })
      .populate('user', 'name email')
      .sort({ createdAt: -1 })
      .limit(50);

    return res.status(200).json(activities);
  } catch (error) {
    next(error);
  }
});

// POST /api/boards/:id/members - Invite a user by email with a role (owner only)
router.post('/:id/members', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid board ID' });
    }

    const { email, role = 'member' } = req.body;
    if (!email || !email.trim()) {
      return res.status(400).json({ message: 'Email is required' });
    }

    if (!['member', 'viewer'].includes(role)) {
      return res.status(400).json({ message: 'Role must be "member" or "viewer"' });
    }

    const board = await Board.findById(req.params.id);
    if (!board) {
      return res.status(404).json({ message: 'Board not found' });
    }

    if (board.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Access denied: only the board owner can invite members' });
    }

    const invitedUser = await User.findOne({ email: email.trim().toLowerCase() });
    if (!invitedUser) {
      return res.status(404).json({ message: 'No user found with that email' });
    }

    const alreadyMember = board.members.some(
      (m) => m.user.toString() === invitedUser._id.toString()
    );
    if (alreadyMember) {
      return res.status(409).json({ message: 'User is already a member of this board' });
    }

    board.members.push({ user: invitedUser._id, role });
    await board.save();

    await logActivity(board._id, req.user._id, `invited ${invitedUser.name} as ${role}`);

    await board.populate([
      { path: 'owner', select: 'name email' },
      { path: 'members.user', select: 'name email' },
    ]);

    return res.status(201).json(board);
  } catch (error) {
    next(error);
  }
});

// PUT /api/boards/:id/members/:userId - Change a member's role (owner only)
router.put('/:id/members/:userId', async (req, res, next) => {
  try {
    if (
      !mongoose.Types.ObjectId.isValid(req.params.id) ||
      !mongoose.Types.ObjectId.isValid(req.params.userId)
    ) {
      return res.status(400).json({ message: 'Invalid board or user ID' });
    }

    const { role } = req.body;
    if (!['member', 'viewer'].includes(role)) {
      return res.status(400).json({ message: 'Role must be "member" or "viewer"' });
    }

    const board = await Board.findById(req.params.id);
    if (!board) {
      return res.status(404).json({ message: 'Board not found' });
    }

    if (board.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Access denied: only the board owner can change roles' });
    }

    if (req.params.userId === board.owner.toString()) {
      return res.status(400).json({ message: "Cannot change the board owner's role" });
    }

    const member = board.members.find(
      (m) => m.user.toString() === req.params.userId
    );
    if (!member) {
      return res.status(404).json({ message: 'Member not found on this board' });
    }

    member.role = role;
    await board.save();

    await board.populate([
      { path: 'owner', select: 'name email' },
      { path: 'members.user', select: 'name email' },
    ]);

    return res.status(200).json(board);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
