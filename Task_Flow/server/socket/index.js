const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { canView } = require('../middleware/boardAccess');

/**
 * Collect unique online users currently connected to a board room.
 */
const getOnlineMembers = (io, boardId) => {
  const room = io.sockets.adapter.rooms.get(boardId);
  if (!room) return [];

  const uniqueUsers = new Map();
  for (const socketId of room) {
    const clientSocket = io.sockets.sockets.get(socketId);
    if (clientSocket?.user) {
      const userId = clientSocket.user._id.toString();
      uniqueUsers.set(userId, {
        _id: userId,
        name: clientSocket.user.name,
        email: clientSocket.user.email,
      });
    }
  }
  return Array.from(uniqueUsers.values());
};

/**
 * Initializes Socket.IO on the HTTP server with JWT auth and per-board rooms.
 */
const initSocket = (httpServer, corsOrigin) => {
  const io = new Server(httpServer, {
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
  });

  // Authenticate every socket connection using the JWT from handshake auth or header
  io.use(async (socket, next) => {
    try {
      const rawToken =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization;

      if (!rawToken) {
        return next(new Error('Authentication error: no token provided'));
      }

      const token = rawToken.startsWith('Bearer ')
        ? rawToken.split(' ')[1]
        : rawToken;

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('-password');

      if (!user) {
        return next(new Error('Authentication error: user not found'));
      }

      socket.user = user;
      next();
    } catch (error) {
      next(new Error('Authentication error: invalid token'));
    }
  });

  io.on('connection', (socket) => {
    // Track joined board rooms on this socket so we can update presence on disconnect
    socket.joinedBoards = new Set();

    socket.on('board:join', async (boardId) => {
      if (!boardId) return;

      // Only allow board members to join the board's socket room
      const access = await canView(boardId, socket.user._id);
      if (access.error) {
        socket.emit('board:error', { message: access.message });
        return;
      }

      const roomName = boardId.toString();
      socket.join(roomName);
      socket.joinedBoards.add(roomName);

      io.to(roomName).emit('board:presence', getOnlineMembers(io, roomName));
    });

    socket.on('board:leave', (boardId) => {
      if (!boardId) return;
      const roomName = boardId.toString();
      socket.leave(roomName);
      socket.joinedBoards.delete(roomName);

      io.to(roomName).emit('board:presence', getOnlineMembers(io, roomName));
    });

    socket.on('disconnect', () => {
      for (const roomName of socket.joinedBoards) {
        io.to(roomName).emit('board:presence', getOnlineMembers(io, roomName));
      }
    });
  });

  return io;
};

module.exports = { initSocket };
