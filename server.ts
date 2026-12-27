import { createApp, settingsFromEnv } from "./server/app";

const port = Number(process.env.PORT) || 3000;
createApp(settingsFromEnv()).listen(port, "0.0.0.0", () => console.log(`Nazar is running on port ${port}`));
