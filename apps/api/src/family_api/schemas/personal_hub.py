from pydantic import BaseModel


class HubAccessResponse(BaseModel):
    enabled: bool
