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


// Fast lookup for an admin's results dashboard
resultSchema.index({ conductedBy: 1, testId: 1, submittedAt: -1 });

// Hard database-level guarantee against duplicate submissions for the same test
resultSchema.index({ testId: 1, studentEmail: 1 }, { unique: true });

module.exports = mongoose.model('Result', resultSchema);