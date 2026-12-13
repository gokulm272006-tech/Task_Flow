const express = require('express');
const mongoose = require('mongoose');
const List = require('../models/List');
const Card = require('../models/Card');
const { protect } = require('../middleware/auth');
const { canView, canEdit } = require('../middleware/boardAccess');
const logActivity = require('../utils/logActivity');

const router = express.Router();

// All list routes require authentication
router.use(protect);

// POST /api/lists - Create a new list in a board
router.post('/', async (req, res, next) => {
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

    await logActivity(boardId, req.user._id, `created list "${list.title}"`);

    const io = req.app.get('io');
    if (io) {
      io.to(boardId.toString()).emit('list:created', {
        list,
        actorId: req.user._id.toString(),
      });
    }

    return res.status(201).json(list);
  } catch (error) {
    next(error);
  }
});

// GET /api/lists/board/:boardId - Get all lists for a board sorted by position
router.get('/board/:boardId', async (req, res, next) => {
  try {
    const access = await canView(req.params.boardId, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    const lists = await List.find({ board: req.params.boardId }).sort({ position: 1 });
    return res.status(200).json(lists);
  } catch (error) {
    next(error);
  }
});

// PUT /api/lists/:id - Update a list title or position
router.put('/:id', async (req, res, next) => {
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

    const io = req.app.get('io');
    if (io) {
      io.to(list.board.toString()).emit('list:updated', {
        list,
        actorId: req.user._id.toString(),
      });
    }

    return res.status(200).json(list);
  } catch (error) {
    next(error);
  }
});

// DELETE /api/lists/:id - Delete a list and all cards inside it
router.delete('/:id', async (req, res, next) => {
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

    await logActivity(list.board, req.user._id, `deleted list "${list.title}"`);

    const io = req.app.get('io');
    if (io) {
      io.to(list.board.toString()).emit('list:deleted', {
        listId: list._id.toString(),
        boardId: list.board.toString(),
        actorId: req.user._id.toString(),
      });
    }

    return res.status(200).json({ message: 'List and its cards deleted successfully' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
