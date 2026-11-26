import { Record } from '@servicenow/sdk/core'

Record({
    $id: Now.ID['855ab8913bb49b90b9b4272a85e45a2d'],
    table: 'sys_atf_schedule_run',
    data: {
        active: 'true',
        browser_name: 'any',
        description: `Run suite 'Loan Desk Demo - smoke checks' on a system with this configuration:
Any browser on any version
Any operating system on any version`,
        order: '100',
        os_name: 'any',
        schedule: '095ab4513bb49b90b9b4272a85e45a9a',
        test_suite: '29361758bfbf41918d246737e51ca610',
    },
})
