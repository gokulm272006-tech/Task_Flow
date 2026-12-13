// const mongoose = require('mongoose');

// const connectDB = async () => {
//   const mongoUri = process.env.MONGO_URI;
//   if (!mongoUri) {
//     throw new Error('MONGO_URI environment variable is not defined');
//   }

//   const conn = await mongoose.connect(mongoUri);
//   console.log(`MongoDB connected: ${conn.connection.host}`);
//   return conn;
// };

// module.exports = connectDB;


const mongoose = require('mongoose');
const dns = require('dns');

dns.setServers(['8.8.8.8']);

const connectDB = async () => {
    const mongoUri = process.env.MONGO_URI;

    if (!mongoUri) {
        throw new Error('MONGO_URI environment variable is not defined');
    }

    const conn = await mongoose.connect(mongoUri);

    console.log(`MongoDB connected: ${conn.connection.host}`);

    return conn;
};

module.exports = connectDB;
