// models/Question.js
const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema({
  topic: { type: String, required: true, trim: true },
  uploadedBy: { type: String, required: true, lowercase: true, trim: true },
  testId: { type: mongoose.Schema.Types.ObjectId, ref: 'Test', required: false },
  questionText: { type: String, required: true },
  options: [{ type: String, required: true }],
  correctAnswer: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

// Explicitly bind to the single 'questions' collection
module.exports = mongoose.models.Question || mongoose.model('Question', questionSchema, 'questions');