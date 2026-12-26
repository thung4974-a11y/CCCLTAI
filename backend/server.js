const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
require("dotenv").config();

const app = require("./app");

if (typeof PhusionPassenger !== "undefined") {
  PhusionPassenger.configure({ autoInstall: false });
  app.listen("passenger", () => {
    if (typeof app.startBackgroundTasksOnce === "function") {
      app.startBackgroundTasksOnce();
    }
  });
} else {
  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => {
    console.log(`TourOS backend listening on port/socket: ${PORT}`);
    if (typeof app.startBackgroundTasksOnce === "function") {
      app.startBackgroundTasksOnce();
    }
  });
}

module.exports = app;
