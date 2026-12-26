const Notification = {
  findAll: async () => {
    return [];
  },
  create: async (data) => {
    return { id: 0, title: data.title, created_at: new Date() };
  },
  markRead: async (id) => {
    return true;
  },
  markAllRead: async () => {
    return true;
  },
};

module.exports = Notification;
