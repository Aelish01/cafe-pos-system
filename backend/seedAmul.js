const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();
const User = require('./models/User');

async function seedAmulSeller() {
  const username = process.env.AMUL_SELLER_USERNAME?.trim() || 'Amul';
  const password = process.env.AMUL_SELLER_PASSWORD || 'Amul@123';
  const name = process.env.AMUL_SELLER_NAME?.trim() || 'Happiness Garden Seller';

  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI must be configured');
  }
  if (password.length < 8) {
    throw new Error('AMUL_SELLER_PASSWORD must be at least 8 characters long');
  }

  await mongoose.connect(process.env.MONGO_URI);
  const hashedPassword = await bcrypt.hash(password, 10);
  const existingUser = await User.findOne({ username });

  if (existingUser) {
    if (existingUser.role !== 'seller' || existingUser.businessUnit !== 'amul') {
      throw new Error(`Username "${username}" already belongs to a different account`);
    }
    existingUser.password = hashedPassword;
    existingUser.isActive = true;
    await existingUser.save();
    console.log(`Amul seller "${username}" credentials updated and account activated.`);
    return;
  }

  await User.create({
    name,
    username,
    password: hashedPassword,
    role: 'seller',
    businessUnit: 'amul',
    isActive: true
  });

  console.log(`Amul seller "${username}" created successfully.`);
}

seedAmulSeller()
  .catch(error => {
    console.error('Unable to seed Amul seller:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
