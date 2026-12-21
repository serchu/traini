export const oauthServices = ['Strava','Suunto'] as const
export type OAuthService = typeof oauthServices[number]
export const destinations = ['Intervals.icu',...oauthServices] as const
export type Destination = typeof destinations[number]
export type Download = 'fit' | 'json' | 'none'

export function finishOptions(selected:Destination[], download:Download, simulated:boolean) {
  return {services:destinations.filter(name=>!simulated && selected.includes(name)),download}
}
