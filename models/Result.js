const mongoose = require('mongoose');

const resultSchema = new mongoose.Schema({
  testId: { type: mongoose.Schema.Types.ObjectId, ref: 'Test', index: true },
  testName: { type: String },
  conductedBy: { type: String, required: true, lowercase: true, trim: true, index: true },
  studentName: String,
  studentEmail: String,
  score: Number,
  totalQuestions: Number,
  answers: [{
    questionText: String,
    chosenAnswer: String,
    correctAnswer: String
  }],
  submittedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Result', resultSchema);