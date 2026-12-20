import { Router } from 'express';
import { RoleName } from '../types/enums';
import { schedulingService } from '../services/scheduling.service';
import { authenticate, authorize } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { allocateBookingSchema, rescheduleAllocationSchema, schedulingOptionsSchema } from '../validators/operations.validator';
import { asyncHandler } from '../utils/date';
import { BadRequestError } from '../utils/errors';
import { sendCreated, sendSuccess } from '../utils/response';

const router = Router();
router.use(authenticate);

router.get(
  '/availability',
  authorize(RoleName.ADMIN, RoleName.MANAGER),
  asyncHandler(async (req, res) => {
    const startTimeStr = req.query.startTime as string | undefined;
    const endTimeStr = req.query.endTime as string | undefined;
    if (!startTimeStr || !endTimeStr) {
      throw new BadRequestError('startTime and endTime ISO query parameters are required');
    }
    const result = await schedulingService.checkAvailability({
      equipmentId: req.query.equipmentId as string | undefined,
      operatorId: req.query.operatorId as string | undefined,
      villageId: req.query.villageId as string | undefined,
      startTime: new Date(startTimeStr),
      endTime: new Date(endTimeStr),
    });
    return sendSuccess(res, result);
  }),
);

router.get(
  '/options',
  authorize(RoleName.ADMIN, RoleName.MANAGER),
  validate({ query: schedulingOptionsSchema }),
  asyncHandler(async (req, res) => {
    const { bookingId, startTime, endTime } = req.query as Record<string, string>;
    return sendSuccess(res, await schedulingService.getOptions(bookingId, new Date(startTime), new Date(endTime)));
  }),
);

router.get(
  '/calendar',
  authorize(RoleName.ADMIN, RoleName.MANAGER, RoleName.ACCOUNTANT, RoleName.OPERATOR),
  asyncHandler(async (req, res) => {
    const result = await schedulingService.getSchedule({
      view: req.query.view as string | undefined,
      startDate: req.query.startDate as string | undefined,
      endDate: req.query.endDate as string | undefined,
    });
    return sendSuccess(res, result);
  }),
);

router.post(
  '/allocate',
  authorize(RoleName.ADMIN, RoleName.MANAGER),
  validate({ body: allocateBookingSchema }),
  asyncHandler(async (req, res) => {
    const result = await schedulingService.allocateBooking(req.body, req.user!.id);
    return sendCreated(res, result, 'Equipment and operator allocated successfully');
  }),
);

router.patch(
  '/allocations/:id/reschedule',
  authorize(RoleName.ADMIN, RoleName.MANAGER),
  validate({ body: rescheduleAllocationSchema }),
  asyncHandler(async (req, res) => {
    const result = await schedulingService.rescheduleAllocation(req.params.id, req.body, req.user!.id);
    return sendSuccess(res, result, 'Allocation rescheduled successfully');
  }),
);

export default router;
