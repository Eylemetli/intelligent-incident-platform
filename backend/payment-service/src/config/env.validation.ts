import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
    PORT: Joi.number().integer().min(1).max(65535).default(3003),

    // PostgreSQL bağlantı bilgileri
    DB_HOST: Joi.string().required(),
    DB_PORT: Joi.number().integer().min(1).max(65535).required(),
    DB_USERNAME: Joi.string().required(),
    DB_PASSWORD: Joi.string().required(),
    DB_DATABASE: Joi.string().required(),

    JWT_SECRET: Joi.string().min(32).required(),

    // Mikroservis iletişim adresleri
    ORDER_SERVICE_URL: Joi.string()
        .uri({ scheme: ['http', 'https'] })
        .required(),

    INCIDENT_SERVICE_URL: Joi.string()
        .uri({ scheme: ['http', 'https'] })
        .required(),

    // Servisler arası yetkilendirme
    INTERNAL_SERVICE_KEY: Joi.string().min(32).required(),
}).unknown(true).prefs({
    abortEarly: false,
});