import {
    ArgumentsHost,
    Catch,
    ExceptionFilter,
    HttpException,
    HttpStatus,
    Logger,
} from '@nestjs/common';
import type { Response, Request } from 'express';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
    private readonly logger = new Logger(GlobalExceptionFilter.name);

    catch(exception: unknown, host: ArgumentsHost): void {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse<Response>();
        const request = ctx.getRequest<Request>();

        // Bilinen HTTP hatalarının durum kodunu koru.
        const status = exception instanceof HttpException
            ? exception.getStatus()
            : HttpStatus.INTERNAL_SERVER_ERROR;

        if (status >= 500) {
            // Ham hata nesnesini ve SQL parametrelerini loglama.
            this.logger.error({
                event: 'request_failed',
                method: request.method,
                statusCode: status,
                errorType: exception instanceof Error
                    ? exception.name
                    : 'UnknownError',
            });
        }

        // Sunucu hatalarında hassas hata detaylarını gizle.
        if (status >= 500) {
            response.status(status).json({
                statusCode: status,
                message: 'Sunucu hatası oluştu',
            });

            return;
        }

        if (exception instanceof HttpException) {
            const errorResponse = exception.getResponse();

            response.status(status).json(
                typeof errorResponse === 'string'
                    ? {
                        statusCode: status,
                        message: errorResponse,
                    }
                    : errorResponse,
            );
        }
    }
}