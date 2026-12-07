const User = require('../models/User');
const OfflineDevice = require('../models/OfflineDevice');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

function isValidDeviceKey(key) {
    if (!key || key.kty !== 'EC' || key.crv !== 'P-256' ||
        typeof key.x !== 'string' || typeof key.y !== 'string') return false;
    try {
        crypto.createPublicKey({ key, format: 'jwk' });
        return true;
    } catch {
        return false;
    }
}

exports.login = async (req, res) => {
    try {
        const { username, password, deviceId, deviceName, publicKey } = req.body || {};

        if (!username || !password) {
            return res.status(400).json({ message: 'Username and password are required' });
        }

        const user = await User.findOne({ username });
        if (!user) {
            return res.status(400).json({ message: 'Invalid username or password' });
        }

        if (!user.isActive) {
            return res.status(403).json({ message: 'Your account is deactivated' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Invalid username or password' });
        }

        const claims = {
            id: user._id,
            role: user.role,
            businessUnit: user.role === 'admin' ? 'both' :
                user.role === 'amulAdmin' ? 'amul' : user.businessUnit || 'cafe'
        };
        const token = jwt.sign(
            claims,
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        let terminalStatus;
        let offlineToken;
        if (user.role === 'seller' && deviceId !== undefined) {
            if (typeof deviceId !== 'string' ||
                !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deviceId) ||
                !isValidDeviceKey(publicKey)) {
                return res.status(400).json({ message: 'A valid registered terminal identity is required' });
            }
            const safePublicKey = {
                kty: 'EC',
                crv: 'P-256',
                x: publicKey.x,
                y: publicKey.y
            };
            const safeDeviceName = typeof deviceName === 'string'
                ? deviceName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80)
                : '';
            let device = await OfflineDevice.findOne({ userId: user._id, deviceId });
            if (device && (device.publicKey.x !== safePublicKey.x || device.publicKey.y !== safePublicKey.y)) {
                return res.status(409).json({
                    message: 'This terminal identity does not match its enrolled security key. Contact an administrator.'
                });
            }
            if (!device) {
                try {
                    device = await OfflineDevice.create({
                        userId: user._id,
                        deviceId,
                        deviceName: safeDeviceName || `POS terminal ${deviceId.slice(0, 6)}`,
                        publicKey: safePublicKey
                    });
                } catch (error) {
                    if (error.code !== 11000) throw error;
                    device = await OfflineDevice.findOne({ userId: user._id, deviceId });
                    if (!device || device.publicKey.x !== safePublicKey.x || device.publicKey.y !== safePublicKey.y) throw error;
                }
            }
            device.lastSeenAt = new Date();
            if (safeDeviceName) device.deviceName = safeDeviceName;
            await device.save();
            terminalStatus = device.status;
            if (device.status === 'approved') {
                offlineToken = jwt.sign(
                    { ...claims, offlineDeviceId: deviceId, offline: true },
                    process.env.JWT_SECRET,
                    { expiresIn: '72h' }
                );
            }
        }

        res.json({
            token,
            ...(terminalStatus ? { terminalStatus } : {}),
            ...(offlineToken ? { offlineToken } : {}),
            user: {
                id: user._id,
                name: user.name,
                username: user.username,
                role: user.role,
                businessUnit: user.role === 'admin' ? 'both' :
                    user.role === 'amulAdmin' ? 'amul' : user.businessUnit || 'cafe'
            }
        });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};