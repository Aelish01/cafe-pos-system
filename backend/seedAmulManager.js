const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();
const User = require('./models/User');

async function seedAmulManager() {
  const username = process.env.AMUL_MANAGER_USERNAME?.trim();
  const password = process.env.AMUL_MANAGER_PASSWORD;
  const name = process.env.AMUL_MANAGER_NAME?.trim() || 'Amul Manager';

  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI must be configured');
  }
  if (!username || !password) {
    throw new Error('AMUL_MANAGER_USERNAME and AMUL_MANAGER_PASSWORD must be configured');
  }
  if (password.length < 8) {
    throw new Error('AMUL_MANAGER_PASSWORD must be at least 8 characters long');
  }

  await mongoose.connect(process.env.MONGO_URI);
  const existingUser = await User.findOne({ username });

  if (existingUser && (existingUser.role !== 'amulAdmin' || existingUser.businessUnit !== 'amul')) {
    throw new Error(`Username "${username}" already belongs to a different account`);
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  if (existingUser) {
    existingUser.name = name;
    existingUser.password = hashedPassword;
    existingUser.isActive = true;
    await existingUser.save();
    console.log(`Amul Manager "${username}" credentials updated and account activated.`);
    return;
  }

  await User.create({
    name,
    username,
    password: hashedPassword,
    role: 'amulAdmin',
    businessUnit: 'amul',
    isActive: true
  });
  console.log(`Amul Manager "${username}" created successfully.`);
}

seedAmulManager()
  .catch(error => {
    console.error('Unable to seed Amul Manager:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
