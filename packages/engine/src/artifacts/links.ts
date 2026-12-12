/** The one address of an output. It opens Library on that output from any conversation, Space link or notification. */
export const artifactLink = (id: string): string => `?room=liber&panel=library&artifact=${id}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
