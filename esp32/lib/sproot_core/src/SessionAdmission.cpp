#include "SessionAdmission.h"

AdmissionPlan planAdmission(const std::vector<OpenConnection> &open, uint32_t remoteIp, size_t maxConnections)
{
  AdmissionPlan plan;
  std::vector<const OpenConnection *> remaining;
  for (const OpenConnection &connection : open)
  {
    if (!connection.confirmed && connection.remoteIp == remoteIp)
    {
      plan.close.push_back(connection.clientId);
    }
    else
    {
      remaining.push_back(&connection);
    }
  }

  size_t count = remaining.size();
  for (const OpenConnection *connection : remaining)
  {
    if (count < maxConnections)
    {
      break;
    }
    if (!connection->confirmed)
    {
      plan.close.push_back(connection->clientId);
      count--;
    }
  }
  plan.admit = count < maxConnections;
  if (!plan.admit)
  {
    plan.close.clear();
  }
  return plan;
}
