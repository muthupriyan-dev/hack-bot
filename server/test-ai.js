import 'dotenv/config';
import OpenAI from 'openai';

const apiKey = process.env.AI_API_KEY || process.env.ABLITERATION_API_KEY;
if (!apiKey) {
  console.error('Set ABLITERATION_API_KEY in the backend .env file before running this check.');
  process.exitCode = 1;
} else {
  const client = new OpenAI({
    apiKey,
    baseURL: process.env.AI_BASE_URL || 'https://api.abliteration.ai/v1',
    timeout: 30_000,
    maxRetries: 0,
  });

  try {
    const result = await client.chat.completions.create({
      model: process.env.AI_MODEL || 'abliterated-model',
      messages: [{ role: 'user', content: 'Respond with: HACKBOT API connection test passed.' }],
      temperature: 0.2,
      max_tokens: 40,
    });
    const reply = result.choices[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) {
      throw new Error('The provider returned an empty response.');
    }
    console.log(`Abliteration API connection succeeded (response received: ${reply.length} characters).`);
  } catch (error) {
    console.error('Abliteration API connection check failed.', {
      name: error?.name,
      status: error?.status,
    });
    process.exitCode = 1;
  }
}
