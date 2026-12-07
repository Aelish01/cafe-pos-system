const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
require('dotenv').config();
const Bill = require('./models/Bill');
const AmulSale = require('./models/AmulSale');
const cleanupLegacyAmulSaleIndex = require('./migrations/cleanupLegacyAmulSaleIndex');

const app = express();

const allowedOrigins = [
    'https://happiness-cafe-system.vercel.app',
    'http://localhost:4200'
];

// app.use(cors({
//     origin: function (origin, callback) {
//         // Postman કે mobile/server-to-server call માટે !origin હોય તો પણ ચાલે
//         if (!origin || allowedOrigins.includes(origin)) {
//             callback(null, true);
//         } else {
//             callback(new Error('Not allowed by CORS'));
//         }
//     },
//     credentials: true
// }));

// Middleware
app.use(cors({
    origin: allowedOrigins,
    credentials: true
}));
app.use(express.json({ limit: '2mb' }));

// Routes Import
const authRoutes = require('./routes/authRoutes');
const menuRoutes = require('./routes/menuRoutes');
const billRoutes = require('./routes/billRoutes');
const userRoutes = require('./routes/userRoutes');
const amulRoutes = require('./routes/amulRoutes');
const amulAiRoutes = require('./routes/amulAiRoutes');
const amulStoreRoutes = require('./routes/amulStoreRoutes');

// API Endpoints
app.use('/api/auth', authRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/bills', billRoutes);
app.use('/api/users', userRoutes);
app.use('/api/amul/ai', amulAiRoutes);
app.use('/api/amul', amulRoutes);
app.use('/api/amul-store', amulStoreRoutes);

const PORT = process.env.PORT || 5000;

async function startServer() {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log('MongoDB Connected Successfully...');
        const removedIndexes = await cleanupLegacyAmulSaleIndex(AmulSale);
        await Promise.all([Bill.init(), AmulSale.init()]);
        if (removedIndexes.length) {
            console.log(`Removed obsolete Amul sale indexes: ${removedIndexes.join(', ')}`);
        }
        app.listen(PORT, () => {
            console.log(`Server is running on port ${PORT}`);
        });
    } catch (error) {
        console.error('Database startup error:', error);
        await mongoose.disconnect();
        process.exitCode = 1;
    }
}

startServer();