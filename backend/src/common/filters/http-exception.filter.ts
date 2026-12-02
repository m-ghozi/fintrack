import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';

/** Formats all errors into the standard error envelope from docs/api-contract.md. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const req = host.switchToHttp().getRequest();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const payload =
        typeof body === 'string'
          ? { message: body }
          : (body as Record<string, unknown>);
      return res.status(status).json({
        success: false,
        statusCode: status,
        error: exception.message,
        message: payload.message ?? exception.message,
        ...(payload.details ? { details: payload.details } : {}),
      });
    }

    this.logger.error(
      `Unhandled error on ${req?.method} ${req?.originalUrl}: ${
        exception instanceof Error ? exception.stack ?? exception.message : String(exception)
      }`,
    );
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Terjadi kesalahan pada server',
    });
  }
}
