const mongoose = require('mongoose');

const testSchema = new mongoose.Schema({
  testName: { type: String, required: true },
  className: { type: String, required: true },
  durationMinutes: { type: Number, required: true },
  totalQuestions: { type: Number, required: true },
  randomQuestionCount: { type: Number, required: true },
  createdBy: { type: String, required: true, lowercase: true, trim: true, index: true },
  adminName: { type: String, default: '' },
  startTime: { type: Date, default: Date.now },
  endTime: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Test', testSchema);