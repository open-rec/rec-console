"""Translate service exceptions at the HTTP boundary."""

from fastapi.responses import JSONResponse


async def upstream_error(request, error):
    return JSONResponse(
        status_code=504 if error.timed_out else 502,
        content={"detail": str(error)},
    )


async def conflict(request, error):
    return JSONResponse(status_code=409, content={"detail": str(error)})
