const TourStaff = require("../models/tourStaff.model");
const Payroll = require("../models/payroll.model");
const Tour = require("../models/tour.model");

exports.listByTour = async (req, res, next) => {
  try {
    const tour = await Tour.findById(req.params.tourId);
    if (!tour) return res.status(404).json({ error: "Tour not found" });
    res.json(await TourStaff.findByTour(req.params.tourId));
  } catch (e) { next(e); }
};

exports.create = async (req, res, next) => {
  try {
    const tourId = req.params.tourId;
    const tour = await Tour.findById(tourId);
    if (!tour) return res.status(404).json({ error: "Tour not found" });

    const { employee_id, role_on_tour, commission_rate } = req.body || {};
    if (!employee_id || !role_on_tour) {
      return res.status(400).json({ error: "employee_id và role_on_tour là bắt buộc" });
    }

    const staff = await TourStaff.create({
      tour_id: Number(tourId),
      employee_id,
      role_on_tour,
      commission_rate: commission_rate ?? 0,
    });
    res.status(201).json(staff);
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "Nhân sự đã được phân công vai trò này trên tour" });
    }
    next(e);
  }
};

exports.update = async (req, res, next) => {
  try {
    const existing = await TourStaff.findById(req.params.id);
    if (!existing || String(existing.tour_id) !== String(req.params.tourId)) {
      return res.status(404).json({ error: "Not found" });
    }
    res.json(await TourStaff.update(req.params.id, req.body));
  } catch (e) { next(e); }
};

exports.remove = async (req, res, next) => {
  try {
    const existing = await TourStaff.findById(req.params.id);
    if (!existing || String(existing.tour_id) !== String(req.params.tourId)) {
      return res.status(404).json({ error: "Not found" });
    }
    await TourStaff.remove(req.params.id);
    res.status(204).send();
  } catch (e) { next(e); }
};
