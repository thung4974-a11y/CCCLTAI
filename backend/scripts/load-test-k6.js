import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '10s', target: 100 },  // Ramp-up to 100 users
    { duration: '20s', target: 500 },  // Ramp-up to 500 CCU
    { duration: '30s', target: 500 },  // Stay at 500 CCU
    { duration: '10s', target: 0 },    // Ramp-down
  ],
  thresholds: {
    http_req_duration: ['p(95)<200', 'p(99)<400'], // 95% of requests should be below 200ms
    http_req_failed: ['rate<0.01'],                 // Error rate < 1%
  },
};

const BASE_URL = __ENV.API_URL || 'http://localhost:4000/api/v1';

export default function () {
  // 1. Browse Tours (70% traffic)
  const toursRes = http.get(`${BASE_URL}/tours`);
  check(toursRes, {
    'tours status is 200': (r) => r.status === 200,
    'tours returned within 200ms': (r) => r.timings.duration < 200,
  });

  sleep(0.5);

  // 2. View Tour Details (20% traffic)
  const tourDetailRes = http.get(`${BASE_URL}/tours/1`);
  check(tourDetailRes, {
    'tour detail status is 200': (r) => r.status === 200,
  });

  sleep(0.5);

  // 3. Concurrent Booking Attempt (10% traffic)
  const bookingPayload = JSON.stringify({
    tour_schedule_id: 1,
    pax: 1,
    unit_price: 1500000,
    payment_status: 'paid',
  });

  const bookingRes = http.post(`${BASE_URL}/bookings`, bookingPayload, {
    headers: { 'Content-Type': 'application/json' },
  });

  check(bookingRes, {
    'booking handled (200, 201 or 400 when full)': (r) => [200, 201, 400, 409].includes(r.status),
  });

  sleep(1);
}
