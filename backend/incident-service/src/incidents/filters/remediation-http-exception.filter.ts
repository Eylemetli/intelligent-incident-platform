import {
    ArgumentsHost,
    BadRequestException,
    Catch,
    ExceptionFilter,
    HttpException,
    HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class RemediationHttpExceptionFilter implements ExceptionFilter {
    catch(exception: unknown, host: ArgumentsHost): void {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse<Response>();

        response.setHeader('Cache-Control', 'no-store');

        if (exception instanceof BadRequestException) {
            response.status(HttpStatus.BAD_REQUEST).json({
                statusCode: HttpStatus.BAD_REQUEST,
                error: 'Bad Request',
                message: 'Invalid remediation request',
            });
            return;
        }

        if (exception instanceof HttpException) {
            const status = exception.getStatus();
            const message =
                status === HttpStatus.UNAUTHORIZED
                    ? 'Unauthorized'
                    : status === HttpStatus.FORBIDDEN
                      ? 'Forbidden'
                      : status === HttpStatus.NOT_FOUND
                        ? 'Not Found'
                        : status === HttpStatus.CONFLICT
                          ? 'Conflict'
                          : 'Request failed';

            response.status(status).json({
                statusCode: status,
                message,
            });
            return;
        }

        response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
            statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
            message: 'Internal server error',
        });
    }
}
