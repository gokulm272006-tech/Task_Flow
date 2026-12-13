const express = require('express');
const mongoose = require('mongoose');
const Card = require('../models/Card');
const List = require('../models/List');
const { protect } = require('../middleware/auth');
const { canView, canEdit } = require('../middleware/boardAccess');
const logActivity = require('../utils/logActivity');

const router = express.Router();

// All card routes require authentication
router.use(protect);

// POST /api/cards - Create a new card in a list
router.post('/', async (req, res, next) => {
  try {
    const title = req.body.title;
    const listId = req.body.listId || req.body.list;
    const boardId = req.body.boardId || req.body.board;
    const { description, labels, dueDate, assignedTo } = req.body;

    if (!title || !title.trim() || !listId) {
      return res.status(400).json({ message: 'Title and listId are required' });
    }

    if (!mongoose.Types.ObjectId.isValid(listId)) {
      return res.status(400).json({ message: 'Invalid list ID' });
    }

    const list = await List.findById(listId);
    if (!list) {
      return res.status(404).json({ message: 'List not found' });
    }

    if (boardId && list.board.toString() !== boardId.toString()) {
      return res.status(400).json({ message: 'List does not belong to the specified board' });
    }

    const access = await canEdit(list.board, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    // Place the new card at the end using the current count of cards in this list
    const position = await Card.countDocuments({ list: list._id });

    const card = await Card.create({
      title: title.trim(),
      description: description ? description.trim() : '',
      list: list._id,
      board: list.board,
      position,
      labels: Array.isArray(labels) ? labels : [],
      dueDate: dueDate || null,
      assignedTo: assignedTo || null,
    });

    await card.populate('assignedTo', 'name email');
    await logActivity(list.board, req.user._id, `created card "${card.title}" in "${list.title}"`);

    const io = req.app.get('io');
    if (io) {
      io.to(list.board.toString()).emit('card:created', {
        card,
        actorId: req.user._id.toString(),
      });
    }

    return res.status(201).json(card);
  } catch (error) {
    next(error);
  }
});

// GET /api/cards/board/:boardId - Get all cards for a board sorted by position
router.get('/board/:boardId', async (req, res, next) => {
  try {
    const access = await canView(req.params.boardId, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    const cards = await Card.find({ board: req.params.boardId })
      .populate('assignedTo', 'name email')
      .sort({ position: 1 });

    return res.status(200).json(cards);
  } catch (error) {
    next(error);
  }
});

// PUT /api/cards/:id/move - Move a card to another list or reorder within the same list
// Note: Defined before PUT /:id so Express never treats "move" ambiguously
router.put('/:id/move', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid card ID' });
    }

    const { toListId, newPosition } = req.body;
    if (!toListId || !mongoose.Types.ObjectId.isValid(toListId)) {
      return res.status(400).json({ message: 'Valid toListId is required' });
    }

    if (typeof newPosition !== 'number' || Number.isNaN(newPosition) || newPosition < 0) {
      return res.status(400).json({ message: 'newPosition must be a non-negative number' });
    }

    const card = await Card.findById(req.params.id);
    if (!card) {
      return res.status(404).json({ message: 'Card not found' });
    }

    const access = await canEdit(card.board, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    const [oldList, toList] = await Promise.all([
      List.findById(card.list),
      List.findById(toListId),
    ]);

    if (!toList) {
      return res.status(404).json({ message: 'Destination list not found' });
    }

    if (toList.board.toString() !== card.board.toString()) {
      return res.status(400).json({ message: 'Cannot move card to a list on another board' });
    }

    const oldListId = card.list;
    const oldPosition = card.position;
    const targetPosition = Math.floor(newPosition);

    // Step 1: Close the gap in the old list by shifting cards after oldPosition down by 1.
    // Exclude the moved card itself so same-list moves don't shift it before Step 3.
    await Card.updateMany(
      { list: oldListId, position: { $gt: oldPosition }, _id: { $ne: card._id } },
      { $inc: { position: -1 } }
    );

    // Step 2: Open space in the destination list by shifting cards at or after targetPosition up by 1.
    // Excluding card._id ensures same-list moves compute final positions accurately.
    await Card.updateMany(
      { list: toListId, position: { $gte: targetPosition }, _id: { $ne: card._id } },
      { $inc: { position: 1 } }
    );

    // Step 3: Save the moved card with its new list and position.
    card.list = toListId;
    card.position = targetPosition;
    await card.save();

    await card.populate('assignedTo', 'name email');

    const moveAction =
      oldListId.toString() === toListId.toString()
        ? `reordered card "${card.title}" in "${toList.title}"`
        : `moved card "${card.title}" from "${oldList?.title || 'list'}" to "${toList.title}"`;
    await logActivity(card.board, req.user._id, moveAction);

    const io = req.app.get('io');
    if (io) {
      io.to(card.board.toString()).emit('card:moved', {
        card,
        fromListId: oldListId.toString(),
        toListId: toListId.toString(),
        actorId: req.user._id.toString(),
      });
    }

    return res.status(200).json(card);
  } catch (error) {
    next(error);
  }
});

// PUT /api/cards/:id - Update card details
router.put('/:id', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid card ID' });
    }

    const card = await Card.findById(req.params.id);
    if (!card) {
      return res.status(404).json({ message: 'Card not found' });
    }

    const access = await canEdit(card.board, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    const { title, description, labels, dueDate, assignedTo } = req.body;

    if (title !== undefined) {
      if (!title.trim()) {
        return res.status(400).json({ message: 'Card title cannot be empty' });
      }
      card.title = title.trim();
    }
    if (description !== undefined) {
      card.description = description;
    }
    if (labels !== undefined) {
      card.labels = Array.isArray(labels) ? labels : [];
    }
    if (dueDate !== undefined) {
      card.dueDate = dueDate || null;
    }
    if (assignedTo !== undefined) {
      card.assignedTo = assignedTo || null;
    }

    await card.save();
    await card.populate('assignedTo', 'name email');

    await logActivity(card.board, req.user._id, `updated card "${card.title}"`);

    const io = req.app.get('io');
    if (io) {
      io.to(card.board.toString()).emit('card:updated', {
        card,
        actorId: req.user._id.toString(),
      });
    }

    return res.status(200).json(card);
  } catch (error) {
    next(error);
  }
});

// DELETE /api/cards/:id - Delete a card
router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid card ID' });
    }

    const card = await Card.findById(req.params.id);
    if (!card) {
      return res.status(404).json({ message: 'Card not found' });
    }

    const access = await canEdit(card.board, req.user._id);
    if (access.error) {
      return res.status(access.error).json({ message: access.message });
    }

    await card.deleteOne();
    await logActivity(card.board, req.user._id, `deleted card "${card.title}"`);

    const io = req.app.get('io');
    if (io) {
      io.to(card.board.toString()).emit('card:deleted', {
        cardId: card._id.toString(),
        listId: card.list.toString(),
        boardId: card.board.toString(),
        actorId: req.user._id.toString(),
      });
    }

    return res.status(200).json({ message: 'Card deleted successfully' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
