const express = require('express');
const mongoose = require('mongoose');
const List = require('../models/List');
const Card = require('../models/Card');
const { protect } = require('../middleware/auth');
const { canView, canEdit } = require('../middleware/boardAccess');

const router = express.Router();

// All list routes require authentication
router.use(protect);

// POST /api/lists - Create a new list in a board
router.post('/', async (req, res) => {
  try {
    const title = req.body.title;
    const boardId = req.body.boardId || req.body.board;

    if (!title || !title.trim() || !boardId) {
      return res.status(400).json({ message: 'Title and boardId are required' });
    }

    const access = await canEdit(boardId, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    // Place the new list at the end using the current count of lists in this board
    const position = await List.countDocuments({ board: boardId });

    const list = await List.create({
      title: title.trim(),
      board: boardId,
      position,
    });

    return res.status(201).json(list);
  } catch (error) {
    console.error('Create list error:', error);
    return res.status(500).json({ message: 'Server error creating list' });
  }
});

// GET /api/lists/board/:boardId - Get all lists for a board sorted by position
router.get('/board/:boardId', async (req, res) => {
  try {
    const access = await canView(req.params.boardId, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    const lists = await List.find({ board: req.params.boardId }).sort({ position: 1 });
    return res.status(200).json(lists);
  } catch (error) {
    console.error('Get lists error:', error);
    return res.status(500).json({ message: 'Server error fetching lists' });
  }
});

// PUT /api/lists/:id - Update a list title or position
router.put('/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid list ID' });
    }

    const list = await List.findById(req.params.id);
    if (!list) {
      return res.status(404).json({ message: 'List not found' });
    }

    const access = await canEdit(list.board, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    if (req.body.title !== undefined) {
      if (!req.body.title.trim()) {
        return res.status(400).json({ message: 'List title cannot be empty' });
      }
      list.title = req.body.title.trim();
    }

    if (typeof req.body.position === 'number') {
      list.position = req.body.position;
    }

    await list.save();
    return res.status(200).json(list);
  } catch (error) {
    console.error('Update list error:', error);
    return res.status(500).json({ message: 'Server error updating list' });
  }
});

// DELETE /api/lists/:id - Delete a list and all cards inside it
router.delete('/:id', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid list ID' });
    }

    const list = await List.findById(req.params.id);
    if (!list) {
      return res.status(404).json({ message: 'List not found' });
    }

    const access = await canEdit(list.board, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    await Card.deleteMany({ list: list._id });
    await list.deleteOne();

    return res.status(200).json({ message: 'List and its cards deleted successfully' });
  } catch (error) {
    console.error('Delete list error:', error);
    return res.status(500).json({ message: 'Server error deleting list' });
  }
});

module.exports = router;
