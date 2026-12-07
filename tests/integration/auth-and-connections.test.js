const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "integration-test-secret-at-least-32-characters";
process.env.FRONTEND_ORIGINS = process.env.FRONTEND_ORIGINS || "";

const { createApp } = require("../../src/app");
const User = require("../../src/models/user");
const ConnectionRequest = require("../../src/models/connectionRequest");

const app = createApp();
let server;
let baseUrl;

async function request(path, options = {}) {
  return fetch(`${baseUrl}${path}`, options);
}

async function createAccount({ firstName, emailId }) {
  const signup = await request("/api/v1/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      firstName,
      lastName: "Tester",
      emailId,
      password: "Strong-Integration-Password-123!",
    }),
  });
  assert.equal(signup.status, 201, await signup.text());

  const login = await request("/api/v1/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      emailId,
      password: "Strong-Integration-Password-123!",
    }),
  });
  assert.equal(login.status, 200);
  const cookies = login.headers.getSetCookie();
  assert.ok(cookies.length > 0, "login should set an authentication cookie");
  return cookies[0].split(";")[0];
}

test.before(async () => {
  const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/devbridge_integration_test";
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  await mongoose.connection.dropDatabase();
  await Promise.all([User.init(), ConnectionRequest.init()]);

  server = app.listen(0);
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("signup, login, and protected profile access work end to end", async () => {
  const cookie = await createAccount({
    firstName: "Aarav",
    emailId: "aarav.integration@example.com",
  });

  const profile = await request("/api/v1/profile/view", {
    headers: { Cookie: cookie },
  });
  assert.equal(profile.status, 200);
  const body = await profile.json();
  assert.equal(body.user.emailId, "aarav.integration@example.com");
  assert.equal(body.user.firstName, "Aarav");
  assert.equal(Object.hasOwn(body.user, "password"), false);

  const anonymous = await request("/api/v1/profile/view");
  assert.equal(anonymous.status, 401);
});

test("connection requests can only be reviewed by their recipient", async () => {
  const senderCookie = await createAccount({
    firstName: "Mira",
    emailId: "mira.integration@example.com",
  });
  const recipientCookie = await createAccount({
    firstName: "Dev",
    emailId: "dev.integration@example.com",
  });

  const recipientProfileResponse = await request("/api/v1/profile/view", {
    headers: { Cookie: recipientCookie },
  });
  const recipient = (await recipientProfileResponse.json()).user;

  const sent = await request(`/api/v1/request/send/interested/${recipient._id}`, {
    method: "POST",
    headers: { Cookie: senderCookie },
  });
  assert.equal(sent.status, 201);
  const requestId = (await sent.json()).request._id;

  const wrongReviewer = await request(`/api/v1/request/review/accepted/${requestId}`, {
    method: "PATCH",
    headers: { Cookie: senderCookie },
  });
  assert.equal(wrongReviewer.status, 404);

  const reviewed = await request(`/api/v1/request/review/accepted/${requestId}`, {
    method: "PATCH",
    headers: { Cookie: recipientCookie },
  });
  assert.equal(reviewed.status, 200);
  assert.equal((await reviewed.json()).request.status, "accepted");

  const connections = await request("/api/v1/user/connections", {
    headers: { Cookie: senderCookie },
  });
  assert.equal(connections.status, 200);
  const connectionBody = await connections.json();
  assert.equal(connectionBody.data.length, 1);
  assert.equal(connectionBody.data[0]._id, recipient._id);
});

test("duplicate signup is rejected by the API", async () => {
  await createAccount({
    firstName: "Nina",
    emailId: "nina.integration@example.com",
  });

  const duplicate = await request("/api/v1/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      firstName: "Nina",
      lastName: "Again",
      emailId: "nina.integration@example.com",
      password: "Strong-Integration-Password-123!",
    }),
  });
  assert.equal(duplicate.status, 409);
});
