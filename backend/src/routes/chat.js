const express = require('express');
const router = express.Router();
const { modifyReadme } = require('../utils/chatModifier');

const CHAT_TIMEOUT_MS = 120000;

router.post('/chat', async (req, res) => {
  let responded = false;

  const timer = setTimeout(() => {
    if (!responded) {
      responded = true;
      res.status(504).json({
        error: 'Request timed out',
        message: 'Chat took too long. Please try again later.',
      });
    }
  }, CHAT_TIMEOUT_MS);

  try {
    const { readme, message } = req.body;

    if (!readme || !message) {
      clearTimeout(timer);
      responded = true;
      return res.status(400).json({ error: 'readme and message are required' });
    }

    const result = await modifyReadme(readme, message);

    clearTimeout(timer);
    if (!responded) {
      responded = true;
      res.json({ type: result.type, readme: result.content, message });
    }
  } catch (err) {
    clearTimeout(timer);
    if (!responded) {
      responded = true;
      console.error('Chat error:', err.message);
      res.status(500).json({ error: 'Failed to process chat message', message: err.message });
    }
  }
});

module.exports = router;
