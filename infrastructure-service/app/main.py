import asyncio
import logging
import os
import random
import secrets
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, AsyncIterator, Literal
from uuid import UUID

import httpx
import psycopg
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, TypeAdapter
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

Action = Literal['create', 'stop', 'delete']
LOG = logging.getLogger('uvicorn.error')
UTC_TIMESTAMP = TypeAdapter(datetime)


class Faults(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
    before_rate: float = Field(default=0, ge=0, le=1)
    after_rate: float = Field(default=0, ge=0, le=1)
    latency_seconds: float = Field(default=0, ge=0, le=30)
    next_failure: Literal['before', 'after'] | None = None


class OperationRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    resource_id: UUID
    action: Action
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)] | None = None


class Server(BaseModel):
    id: UUID
    name: str
    state: Literal['provisioning', 'running', 'stopped', 'deleted']
    created_at: datetime
    running_at: datetime | None
    stopped_at: datetime | None


class Operation(BaseModel):
    id: UUID
    resource_id: UUID
    action: Action
    created_at: datetime
    applied_at: datetime | None
    server: Server | None


async def connect() -> psycopg.AsyncConnection:
    return await psycopg.AsyncConnection.connect(os.environ['INFRA_DATABASE_URL'], row_factory=dict_row)


async def business_time(client: httpx.AsyncClient) -> datetime:
    try:
        response = await client.get(os.environ['BILLING_CLOCK_URL'])
        response.raise_for_status()
        value = UTC_TIMESTAMP.validate_json(response.content)
        if value.tzinfo is None:
            raise ValueError('The billing clock must return a timezone-aware timestamp.')
        return value.astimezone(UTC)
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(503, 'Billing clock unavailable') from error


async def finish_provisioning(client: httpx.AsyncClient) -> None:
    while True:
        try:
            async with await connect() as db:
                eligible = await (await db.execute('''
                    SELECT id FROM provider_servers
                    WHERE state = 'provisioning' AND ready_after <= clock_timestamp()
                    ORDER BY ready_after LIMIT 100
                ''')).fetchall()
            if eligible:
                now = await business_time(client)
                async with await connect() as db:
                    await db.execute('''
                        UPDATE provider_servers SET state = 'running', running_at = greatest(created_at, %s)
                        WHERE id = ANY(%s) AND state = 'provisioning'
                    ''', (now, [row['id'] for row in eligible]))
        except (HTTPException, psycopg.Error) as error:
            LOG.warning('Provisioning check failed (%s)', type(error).__name__)
        await asyncio.sleep(0.25)


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    token = os.environ['INFRA_TOKEN']
    if not token:
        raise ValueError('INFRA_TOKEN must be set')
    application.state.create_delay = TypeAdapter(Annotated[float, Field(ge=1, le=60)]).validate_python(
        os.environ.get('INFRA_CREATE_DELAY_SECONDS', '3'))
    defaults = Faults(before_rate=os.environ.get('INFRA_FAILURE_BEFORE_RATE', '0'),
                      after_rate=os.environ.get('INFRA_FAILURE_AFTER_RATE', '0'),
                      latency_seconds=os.environ.get('INFRA_RESPONSE_LATENCY_SECONDS', '0'))
    async with await connect() as db:
        await db.execute('SELECT pg_advisory_xact_lock(41875021)')
        await db.execute(Path(__file__).with_name('schema.sql').read_text(encoding='utf-8'))
        await db.execute('''
            INSERT INTO provider_faults (before_rate, after_rate, latency_seconds) VALUES (%s, %s, %s)
            ON CONFLICT DO NOTHING
        ''', (defaults.before_rate, defaults.after_rate, defaults.latency_seconds))
    async with httpx.AsyncClient(headers={'X-Internal-Token': token}, timeout=3) as client:
        application.state.clock_client = client
        worker = asyncio.create_task(finish_provisioning(client))
        try:
            yield
        finally:
            worker.cancel()
            await asyncio.gather(worker, return_exceptions=True)


app = FastAPI(title='Mini-Cloud infrastructure simulator', lifespan=lifespan)


def verify_token(internal_token: Annotated[str, Header(alias='X-Internal-Token')] = '') -> None:
    if not secrets.compare_digest(internal_token.encode(), os.environ['INFRA_TOKEN'].encode()):
        raise HTTPException(401, 'Invalid internal token')


RequireToken = [Depends(verify_token)]


@app.get('/health')
async def health() -> dict[str, str]:
    try:
        async with await connect() as db:
            await db.execute('SELECT 1')
    except psycopg.Error as error:
        raise HTTPException(503, 'Provider database unavailable') from error
    return {'status': 'ready'}


async def read_server(db: psycopg.AsyncConnection, resource_id: UUID) -> Server | None:
    row = await (await db.execute('SELECT * FROM provider_servers WHERE id = %s', (resource_id,))).fetchone()
    return Server.model_validate(row) if row else None


@app.get('/servers/{resource_id}', dependencies=RequireToken)
async def get_server(resource_id: UUID) -> Server:
    async with await connect() as db:
        server = await read_server(db, resource_id)
    if server is None:
        raise HTTPException(404, 'Unknown resource')
    return server


@app.get('/servers', dependencies=RequireToken)
async def list_servers(request: Request) -> list[Server]:
    if request.query_params:
        raise HTTPException(400, 'Unknown query parameter')
    async with await connect() as db:
        rows = await (await db.execute('SELECT * FROM provider_servers ORDER BY created_at, id')).fetchall()
    return [Server.model_validate(row) for row in rows]


@app.get('/operations/{operation_id}', dependencies=RequireToken)
async def get_operation(operation_id: UUID) -> Operation:
    async with await connect() as db:
        row = await (await db.execute('SELECT * FROM provider_operations WHERE id = %s', (operation_id,))).fetchone()
        if row is None:
            raise HTTPException(404, 'Unknown operation')
        return Operation(**row, server=await read_server(db, row['resource_id']))


@app.put('/faults', dependencies=RequireToken)
async def set_faults(faults: Faults) -> Faults:
    if os.environ.get('INFRA_ENABLE_FAULT_CONTROLS', 'false').lower() != 'true':
        raise HTTPException(404, 'Fault controls are disabled')
    async with await connect() as db:
        await db.execute('''
            UPDATE provider_faults SET before_rate = %s, after_rate = %s,
                latency_seconds = %s, next_failure = %s
        ''', (faults.before_rate, faults.after_rate, faults.latency_seconds, faults.next_failure))
    return faults


def choose_failure(faults: Faults) -> Literal['before', 'after'] | None:
    if faults.next_failure:
        return faults.next_failure
    if random.random() < faults.before_rate:
        return 'before'
    if random.random() < faults.after_rate:
        return 'after'
    return None


async def apply_action(db: psycopg.AsyncConnection, payload: OperationRequest, now: datetime, delay: float) -> bool:
    if payload.action == 'create':
        result = await db.execute('''
            INSERT INTO provider_servers (id, name, state, created_at, ready_after)
            VALUES (%s, %s, 'provisioning', %s, clock_timestamp() + %s) ON CONFLICT DO NOTHING
        ''', (payload.resource_id, payload.name, now, timedelta(seconds=delay)))
    elif payload.action == 'stop':
        result = await db.execute('''
            UPDATE provider_servers SET state = CASE WHEN state = 'deleted' THEN state ELSE 'stopped' END,
                stopped_at = coalesce(stopped_at, greatest(created_at, running_at, %s)) WHERE id = %s
        ''', (now, payload.resource_id))
    else:
        result = await db.execute('''
            UPDATE provider_servers SET state = 'deleted',
                stopped_at = coalesce(stopped_at, greatest(created_at, running_at, %s)) WHERE id = %s
        ''', (now, payload.resource_id))
    return result.rowcount == 1


@app.put('/operations/{operation_id}', dependencies=RequireToken)
async def submit(operation_id: UUID, payload: OperationRequest, request: Request) -> Operation:
    if (payload.action == 'create') != (payload.name is not None):
        raise HTTPException(422, 'Provide a name for create operations only')
    now = await business_time(request.app.state.clock_client)
    canonical = payload.model_dump(mode='json')
    failure = None
    action_conflict = False
    async with await connect() as db:
        await db.execute('''
            INSERT INTO provider_operations (id, resource_id, action, request, created_at)
            VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING
        ''', (operation_id, payload.resource_id, payload.action, Jsonb(canonical), now))
        row = await (await db.execute('SELECT * FROM provider_operations WHERE id = %s FOR UPDATE',
                                      (operation_id,))).fetchone()
        if row['request'] != canonical:
            raise HTTPException(409, 'Operation ID belongs to a different request')
        settings = await (await db.execute('''
            SELECT before_rate, after_rate, latency_seconds, next_failure FROM provider_faults FOR UPDATE
        ''')).fetchone()
        faults = Faults.model_validate(settings)
        if row['applied_at'] is None:
            failure = choose_failure(faults)
            if faults.next_failure:
                await db.execute('UPDATE provider_faults SET next_failure = NULL')
            if failure != 'before':
                applied = await apply_action(db, payload, now, request.app.state.create_delay)
                if applied:
                    await db.execute('UPDATE provider_operations SET applied_at = %s WHERE id = %s',
                                     (now, operation_id))
                    row['applied_at'] = now
                else:
                    action_conflict = True
        result = Operation(**row, server=await read_server(db, payload.resource_id))
    await asyncio.sleep(faults.latency_seconds)
    if action_conflict:
        raise HTTPException(409, 'Resource already exists or is unavailable for this operation')
    if failure:
        LOG.warning('Injected provider failure operation_id=%s resource_id=%s stage=%s',
                    operation_id, payload.resource_id, failure)
        raise HTTPException(503, 'Simulated provider error')
    return result
