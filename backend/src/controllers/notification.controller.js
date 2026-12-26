const Notification = require("../models/notification.model");

exports.list = async (_req, res, next) => {
  try { res.json(await Notification.findAll()); } catch (e) { next(e); }
};

exports.create = async (req, res, next) => {
  try {
    const { title } = req.body || {};
    if (!title) return res.status(400).json({ error: "title là bắt buộc" });
    res.status(201).json(await Notification.create(req.body));
  } catch (e) { next(e); }
};

exports.markRead = async (req, res, next) => {
  try {
    await Notification.markRead(req.params.id);
    res.status(204).send();
  } catch (e) { next(e); }
};

exports.markAllRead = async (_req, res, next) => {
  try {
    await Notification.markAllRead();
    res.status(204).send();
  } catch (e) { next(e); }
};
