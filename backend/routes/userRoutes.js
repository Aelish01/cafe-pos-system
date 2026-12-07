const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');
const { getAllUsers, createUser, updateUser, resetPassword, toggleUserStatus, deleteUser } = require('../controllers/userController');
const { getOfflineDevices, updateOfflineDeviceStatus } = require('../controllers/offlineDeviceController');

router.get('/offline-devices', authMiddleware, adminMiddleware, getOfflineDevices);
router.patch('/offline-devices/:id', authMiddleware, adminMiddleware, updateOfflineDeviceStatus);
router.get('/', authMiddleware, adminMiddleware, getAllUsers);
router.post('/', authMiddleware, adminMiddleware, createUser);
router.put('/:id', authMiddleware, adminMiddleware, updateUser);
router.put('/:id/reset-password', authMiddleware, adminMiddleware, resetPassword);
router.put('/:id/toggle-status', authMiddleware, adminMiddleware, toggleUserStatus);
router.delete('/:id', authMiddleware, adminMiddleware, deleteUser);

module.exports = router;
