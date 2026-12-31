/* eslint-disable  @typescript-eslint/no-explicit-any */
import {
  EventFilter,
  EventMapping,
  FilterOperator,
  PixelEventMapping,
  RecordFilter,
  TrackingEventType,
} from "../plugin";
import {
  JournifyDefaultEvent,
  JournifyEvent,
  JournifyEventType,
  MappedEvent,
} from "../../../domain/event";
import { getValue } from "./value";
import { coerceToType } from "../../../lib/utils";
import { compareValue } from "./compare";
import { matchRecordFilter, RecordFilters } from "./recordFilter";

export interface EventMapperFactory {
  newEventMapper(
    eventMappings: EventMapping[],
    recordFilters?: RecordFilter[],
  ): EventMapper;
}

export interface EventMapper {
  applyEventMapping(event: JournifyEvent): MappedEvent[];
}

export class EventMapperFactoryImpl implements EventMapperFactory {
  public newEventMapper(
    eventMappings: EventMapping[],
    recordFilters?: RecordFilter[],
  ): EventMapper {
    return new EventMapperImpl(eventMappings, recordFilters);
  }
}

export class EventMapperImpl implements EventMapper {
  private readonly eventMappings: EventMapping[];
  private readonly recordFilters: RecordFilters;
  private readonly pageEventsMapping: Record<string, PixelEventMapping[]> = {};
  private readonly trackEventsMapping: Record<string, PixelEventMapping[]> = {};
  private readonly groupEventsMapping: Record<string, PixelEventMapping[]> = {};
  private readonly identifyEventsMapping: Record<string, PixelEventMapping[]> =
    {};

  constructor(eventMappings: EventMapping[], recordFilters?: RecordFilter[]) {
    this.eventMappings = eventMappings;
    this.recordFilters = new RecordFilters(recordFilters);
    this.init();
  }

  public applyEventMapping(event: JournifyEvent): MappedEvent[] {
    let eventMappings: PixelEventMapping[];
    switch (event.type) {
      case JournifyEventType.TRACK:
        eventMappings = this.trackEventsMapping[event.event];
        break;
      case JournifyEventType.PAGE:
        eventMappings =
          this.pageEventsMapping[event.event || JournifyDefaultEvent.PAGE];
        break;
      case JournifyEventType.GROUP:
        eventMappings =
          this.groupEventsMapping[event.event || JournifyDefaultEvent.GROUP];
        break;
      case JournifyEventType.IDENTIFY:
        eventMappings =
          this.identifyEventsMapping[
            event.event || JournifyDefaultEvent.IDENTIFY
          ];
        break;
      default:
        return [];
    }

    if (!eventMappings || eventMappings.length === 0) {
      return [];
    }

    // the "Any record" filter gates every event
    if (!matchRecordFilter(event, this.recordFilters.anyRecord())) {
      return [];
    }

    const mappedEvents: MappedEvent[] = [];
    for (const mapping of eventMappings) {
      if (
        matchFilters(event, mapping.filters) &&
        matchRecordFilter(event, mapping.recordFilter)
      ) {
        mappedEvents.push({
          pixelEventName: mapping.pixelEventName,
        });
      }
    }

    return mappedEvents;
  }

  private init(): void {
    for (const mapping of this.eventMappings) {
      if (!mapping.enabled) {
        continue;
      }

      const pixelMapping: PixelEventMapping = {
        pixelEventName: mapping.destination_event_key,
        filters: mapping.filters,
        recordFilter: this.recordFilters.forEvent(
          mapping.event_type,
          mapping.event_name,
          mapping.destination_event_key,
        ),
      };

      switch (mapping.event_type) {
        case TrackingEventType.TRACK_EVENT:
          if (!this.trackEventsMapping[mapping.event_name]) {
            this.trackEventsMapping[mapping.event_name] = [];
          }
          this.trackEventsMapping[mapping.event_name].push(pixelMapping);
          break;

        case TrackingEventType.PAGE_EVENT:
          if (!this.pageEventsMapping[JournifyDefaultEvent.PAGE]) {
            this.pageEventsMapping[JournifyDefaultEvent.PAGE] = [];
          }
          this.pageEventsMapping[JournifyDefaultEvent.PAGE].push(pixelMapping);
          break;

        case TrackingEventType.GROUP_EVENT:
          if (!this.groupEventsMapping[JournifyDefaultEvent.GROUP]) {
            this.groupEventsMapping[JournifyDefaultEvent.GROUP] = [];
          }
          this.groupEventsMapping[JournifyDefaultEvent.GROUP].push(
            pixelMapping,
          );
          break;

        case TrackingEventType.IDENTIFY_EVENT:
          if (!this.identifyEventsMapping[JournifyDefaultEvent.IDENTIFY]) {
            this.identifyEventsMapping[JournifyDefaultEvent.IDENTIFY] = [];
          }
          this.identifyEventsMapping[JournifyDefaultEvent.IDENTIFY].push(
            pixelMapping,
          );
          break;
      }
    }
  }
}

function matchFilters(event: object, filters: EventFilter[]): boolean {
  if (filters) {
    for (const filter of filters) {
      if (!matchFilter(event, filter)) {
        return false;
      }
    }
  }

  return true;
}

function matchFilter(event: object, filter: EventFilter): boolean {
  const eventValue = getValue(event, filter.field);
  switch (filter.operator) {
    case FilterOperator.EMPTY:
      return isEmpty(eventValue);

    case FilterOperator.NOT_EMPTY:
      return !isEmpty(eventValue);

    // These check the whole list of values at once
    case FilterOperator.IN:
    case FilterOperator.NOT_IN:
    case FilterOperator.EXISTS:
    case FilterOperator.NOT_EXISTS:
      return compareValue(
        eventValue,
        eventValue !== undefined,
        filter.value,
        filter.operator,
      );
  }

  // A filter with multiple values matches if any of them does, same as the server-side mapper
  const filterValues = Array.isArray(filter.value)
    ? filter.value
    : [filter.value];
  return filterValues.some((filterValue) =>
    compareValues(eventValue, filterValue, filter.operator),
  );
}

function compareValues(
  eventValue: any,
  filterValue: any,
  operator: FilterOperator,
): boolean {
  const coercedFilterValue: any = coerceToType(filterValue, eventValue);
  switch (operator) {
    case FilterOperator.EQUALS:
      return eventValue === coercedFilterValue;

    case FilterOperator.NOT_EQUALS:
      return eventValue !== coercedFilterValue;

    case FilterOperator.CONTAINS:
      return contains(eventValue, filterValue);

    case FilterOperator.NOT_CONTAINS:
      return !contains(eventValue, filterValue);

    case FilterOperator.STARTS_WITH:
      return typeof eventValue === "string" && eventValue.startsWith(filterValue);

    case FilterOperator.ENDS_WITH:
      return typeof eventValue === "string" && eventValue.endsWith(filterValue);

    case FilterOperator.GREATER_THAN:
      return eventValue > coercedFilterValue;

    case FilterOperator.GREATER_THAN_OR_EQ:
      return eventValue >= coercedFilterValue;

    case FilterOperator.LESS_THAN:
      return eventValue < coercedFilterValue;

    case FilterOperator.LESS_THAN_OR_EQ:
      return eventValue <= coercedFilterValue;
  }

  return false;
}

function contains(eventValue: any, filterValue: any): boolean {
  return (
    (typeof eventValue === "string" || Array.isArray(eventValue)) &&
    eventValue.includes(filterValue)
  );
}

// Zero counts as empty, same as the server-side mapper
function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === "" || value === 0;
}
