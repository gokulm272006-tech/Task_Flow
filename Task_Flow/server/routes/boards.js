const express = require('express');
const mongoose = require('mongoose');
const Board = require('../models/Board');
const List = require('../models/List');
const Card = require('../models/Card');
const { protect } = require('../middleware/auth');
const { canView } = require('../middleware/boardAccess');

const router = express.Router();

// All board routes require authentication
router.use(protect);

// POST /api/boards - Create a new board with the creator as owner
router.post('/', async (req, res) => {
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
    console.error('Create board error:', error);
    return res.status(500).json({ message: 'Server error creating board' });
  }
});

// GET /api/boards - Get all boards where the current user is a member
router.get('/', async (req, res) => {
  try {
    const boards = await Board.find({ 'members.user': req.user._id })
      .populate('owner', 'name email')
      .populate('members.user', 'name email')
      .sort({ createdAt: -1 });

    return res.status(200).json(boards);
  } catch (error) {
    console.error('Get boards error:', error);
    return res.status(500).json({ message: 'Server error fetching boards' });
  }
});

// GET /api/boards/:id - Get a single board (members only)
router.get('/:id', async (req, res) => {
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
    console.error('Get board error:', error);
    return res.status(500).json({ message: 'Server error fetching board' });
  }
});

// DELETE /api/boards/:id - Delete a board and its lists/cards (owner only)
router.delete('/:id', async (req, res) => {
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

    await Card.deleteMany({ board: board._id });
    await List.deleteMany({ board: board._id });
    await board.deleteOne();

    return res.status(200).json({ message: 'Board deleted successfully' });
  } catch (error) {
    console.error('Delete board error:', error);
    return res.status(500).json({ message: 'Server error deleting board' });
  }
});

module.exports = router;
