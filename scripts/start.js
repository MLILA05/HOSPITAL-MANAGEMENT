import app, { getDatabase } from '../src/app.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const { client } = await getDatabase().catch(error => {
  console.error('Could not connect to MongoDB. Check MONGODB_URI and confirm MongoDB is running.');
  throw error;
});
const server = app.listen(port, host, () => console.log('Local: http://' + host + ':' + server.address().port));
server.on('error', async error => {
  console.error(error.message);
  await client.close();
  process.exitCode = 1;
});
process.once('SIGINT', () => server.close(() => client.close()));
process.once('SIGTERM', () => server.close(() => client.close()));
