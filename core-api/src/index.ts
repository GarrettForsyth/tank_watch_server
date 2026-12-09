import dotenv from 'dotenv';
dotenv.config({ path: `.env.${process.env.NODE_ENV}` });
import { app } from './app';
import { BreachRepository } from './repositories/BreachRepository';
import { startBreachSubscriber } from './subscribers/breachSubscriber';
import { NotificationRepository } from './repositories/NotificationRepository';
import { startPushTokenSubscriber } from './subscribers/pushTokenSubscriber';

startBreachSubscriber(new BreachRepository());
startPushTokenSubscriber(new NotificationRepository());

const port = process.env.PORT ? parseInt(process.env.PORT) : 3000;

app.listen(port, () => {
    console.log(`API server listening on port ${port}`);
});
